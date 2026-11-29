<?php

namespace Tests\Feature;

use App\Models\Profile;
use App\Models\Role;
use App\Models\Tribe;
use App\Models\User;
use App\Models\WorshipNote;
use App\Models\WorshipVideo;
use App\Models\WorshipView;
use App\Services\WorshipSync;
use App\Support\PlatformManager;
use App\Support\PlatformSettings;
use App\Support\WorshipTitle;
use Database\Seeders\RolesAndPermissionsSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * « Mes cultes » : les cultes du dimanche de la chaine YouTube (regle : direct commence un dimanche a l'heure de
 * Chicoutimi, la date du titre ne compte pas), les parties d'un direct coupe, les series, la lecture dans
 * l'application, les notes personnelles (lues par leur auteur seul) et la page du compte de gestion.
 */
class MesCultesTest extends TestCase
{
    use RefreshDatabase;

    private const KEY = 'AIzaTEST-cle-de-test-0000000000000000';

    private Tribe $tribe;

    private int $n = 0;

    /** @var array<string, array<string, mixed>> videos renvoyees par la fausse API */
    private array $api = [];

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow(Carbon::parse('2026-11-24 10:00:00', 'America/Toronto'));
        $this->seed(RolesAndPermissionsSeeder::class);
        $this->tribe = Tribe::create(['name' => 'Juda', 'slug' => 'juda']);
        config(['services.youtube.key' => self::KEY, 'services.youtube.channel' => '@vasesdhonneurchicoutimi']);
        Storage::fake('public');
        // Meme cache qu'en production (table, valeurs relues sans recreer d'objets) : un catalogue mis en cache
        // sous forme d'objets serait illisible a la requete suivante (defaut trouve a l'essai du 27/11).
        config(['cache.default' => 'database']);
        Cache::flush();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    // ---------------------------------------------------------------- titres et regle du dimanche

    public function test_the_theme_and_the_preacher_are_cut_from_the_published_title_without_inventing_anything(): void
    {
        $cases = [
            'DEVENIR UN PORTEUR DE GLOIRE | Pasteur Abraham Andebi | 22/11/2026' => ['DEVENIR UN PORTEUR DE GLOIRE', 'Pasteur Abraham Andebi'],
            'LA GLOIRE DE DIEU l APOTRE MOHAMMED SANOGO l 11-10-2026' => ['LA GLOIRE DE DIEU', 'APOTRE MOHAMMED SANOGO'],
            "VAINCRE L'ESPRIT D'ABAISSEMENT | Junior N'Guetta | 18/10/2026" => ["VAINCRE L'ESPRIT D'ABAISSEMENT", "Junior N'Guetta"],
            'SPÉCIAL FÊTE DES MÈRES - LES 3 PHASES DE LA CONSECRATION POUR ETRE OINT I Apôtre Mohammed Sanogo' => ['SPÉCIAL FÊTE DES MÈRES - LES 3 PHASES DE LA CONSECRATION POUR ETRE OINT', 'Apôtre Mohammed Sanogo'],
            'Délivrances et Guérisons par le sang de Jésus-Christ | Pasteur Abraham Andebi I 05/04/2026' => ['Délivrances et Guérisons par le sang de Jésus-Christ', 'Pasteur Abraham Andebi'],
            'DEVELOPPER LA FIDÉLITÉ POUR TROUVER ET ACCOMPLIR SA DESTINÉE (PART 2)|PST Abraham Andebi |12/07/2026' => ['DEVELOPPER LA FIDÉLITÉ POUR TROUVER ET ACCOMPLIR SA DESTINÉE (PART 2)', 'PST Abraham Andebi'],
            'Message - TRIOMPHER DE L\'EMPIRE DU DIABLE (PART 3) | Pasteur Abraham Andebi | 21/06/2026' => ["TRIOMPHER DE L'EMPIRE DU DIABLE (PART 3)", 'Pasteur Abraham Andebi'],
            '2H DE PRIÈRE NON-STOP | 04/11/2026' => ['2H DE PRIÈRE NON-STOP', null],
            'LE COMBAT PARTIE I' => ['LE COMBAT PARTIE I', null],
            // Emoji en tete et accent en fin : jamais coupes en deux (UTF-8 intact, defaut trouve a l'essai du 27/11).
            '✨ 𝐌𝐈𝐑𝐀𝐂𝐋𝐄 𝐙𝐎𝐍𝐄 !✨ Le rendez-vous est maintenant pris ! #miracle' => ['✨ 𝐌𝐈𝐑𝐀𝐂𝐋𝐄 𝐙𝐎𝐍𝐄 !✨ Le rendez-vous est maintenant pris ! #miracle', null],
            'VOICI LE TEMPS DE LA MOISSON, À | Pasteur X' => ['VOICI LE TEMPS DE LA MOISSON, À', 'Pasteur X'],
            '— Délivrance · | Frère Éloi —' => ['Délivrance', 'Frère Éloi'],
        ];
        foreach ($cases as $title => [$theme, $preacher]) {
            $parsed = WorshipTitle::parse($title);
            $this->assertSame(['theme' => $theme, 'preacher' => $preacher], $parsed, $title);
            $this->assertNotFalse(json_encode($parsed), $title);
        }

        // Meme serie : accents, apostrophes typographiques et numero de partie ignores.
        $this->assertSame(WorshipTitle::seriesKey('DEVELOPPER LA FIDÉLITÉ POUR TROUVER ET ACCOMPLIR SA DESTINÉE'),
            WorshipTitle::seriesKey('DEVELOPPER LA FIDÉLITÉ POUR TROUVER ET ACCOMPLIR SA DESTINÉE (PART 2)'));
        $this->assertSame(WorshipTitle::seriesKey('DE LA PRISON À LA PRIMATURE : L’IMPORTANCE DES SONGES'),
            WorshipTitle::seriesKey("DE LA PRISON A LA PRIMATURE : L'IMPORTANCE DES SONGES"));
        $this->assertNotSame(WorshipTitle::seriesKey("L'ART DE TRIOMPHER DE L'EMPIRE DU DIABLE"), WorshipTitle::seriesKey("TRIOMPHER DE L'EMPIRE DU DIABLE"));
    }

    public function test_a_culte_is_a_live_that_started_on_a_sunday_in_chicoutimi_whatever_the_date_in_its_title(): void
    {
        // Dimanche 9 h 32 (heure normale de l'Est).
        $this->assertNull(WorshipSync::attributes($this->item('a', 'X | P | 22/11/2026', '2026-11-22T14:32:00Z'))['auto_reason']);
        // Dimanche 9 h 31 en heure d'ete.
        $this->assertNull(WorshipSync::attributes($this->item('b', 'X', '2026-10-25T13:31:00Z'))['auto_reason']);
        // Titre date d'un mercredi... mais diffuse un dimanche : c'est un culte ; et l'inverse ne l'est pas.
        $this->assertNull(WorshipSync::attributes($this->item('c', 'X | 14-10-2026', '2026-10-18T13:30:00Z'))['auto_reason']);
        $this->assertSame('not_sunday', WorshipSync::attributes($this->item('d', 'LA GLOIRE DE DIEU - Partie 3 l APOTRE l 14-10-2026', '2026-10-21T23:24:00Z'))['auto_reason']);
        // Dimanche en UTC mais samedi soir a Chicoutimi.
        $this->assertSame('not_sunday', WorshipSync::attributes($this->item('e', 'X', '2026-11-22T02:00:00Z'))['auto_reason']);
        // Video publiee un dimanche sans direct, faux depart de 28 s.
        $this->assertSame('not_live', WorshipSync::attributes($this->item('f', 'X', null, publishedAt: '2026-11-22T15:00:00Z'))['auto_reason']);
        $this->assertSame('too_short', WorshipSync::attributes($this->item('g', 'X', '2026-11-22T14:00:00Z', 'PT28S'))['auto_reason']);
        // Direct en cours : duree inconnue, retenu.
        $live = WorshipSync::attributes($this->item('h', 'X', '2026-11-22T14:00:00Z', 'P0D', 'live'));
        $this->assertNull($live['auto_reason']);
        $this->assertSame('live', $live['live_status']);
        $this->assertNull($live['duration_seconds']);
        $this->assertSame('2026-11-22', $live['service_date']);
    }

    // ---------------------------------------------------------------- synchronisation

    public function test_the_sync_keeps_sunday_cultes_groups_a_cut_live_into_parts_and_hosts_the_thumbnails(): void
    {
        $this->channel([
            $this->item('RFOoItQG9Gg', 'DEVENIR UN PORTEUR DE GLOIRE | Pasteur Abraham Andebi | 22/11/2026', '2026-11-22T14:32:00Z', 'PT2H48M41S'),
            $this->item('mercredi000', 'LA VICTOIRE SUR LES PENSEES DES HOMMES l PASTEUR ABRAHAM ANDEBI l 18-11-2026', '2026-11-19T00:37:00Z', 'PT1H47M'),
            $this->item('QexVjy5zRII', 'DEVENIR UN PORTEUR DE GLOIRE | Pasteur Abraham Andebi | 15/11/2026', '2026-11-15T14:31:00Z', 'PT2H20M'),
            // Direct coupe le 20 septembre : deux parties du meme culte.
            $this->item('YXrNVCssbDU', 'DE LA PRISON À LA PRIMATURE : L’IMPORTANCE DES SONGES | Pasteur Abraham Andebi | 20/09/2026', '2026-09-20T14:28:00Z', 'PT1H51M7S'),
            $this->item('partie1aaaa', 'DE LA PRISON À LA PRIMATURE : L’IMPORTANCE DES SONGES | Pasteur Abraham Andebi | 20/09/2026', '2026-09-20T13:42:00Z', 'PT13M59S'),
        ]);

        $status = (new WorshipSync)->run(true);
        $this->assertTrue($status['ok'], (string) $status['error']);
        $this->assertSame(5, $status['videos']);
        $this->assertSame(3, $status['units'], '1 chaine + 1 page + 1 lot de details');
        $this->assertStringNotContainsString(self::KEY, json_encode(Cache::get(WorshipSync::STATUS_KEY)));

        $this->assertSame(5, WorshipVideo::count());
        $this->assertSame('set_aside', WorshipVideo::where('youtube_id', 'mercredi000')->first()->managerState());
        $first = WorshipVideo::where('youtube_id', 'partie1aaaa')->first();
        $second = WorshipVideo::where('youtube_id', 'YXrNVCssbDU')->first();
        $this->assertNull($first->part_of_id);
        $this->assertSame($first->id, $second->part_of_id);
        $this->assertSame(2, $second->part_number);

        // Miniatures hebergees : grande et petite pour un culte, petite pour une video ecartee.
        $culte = WorshipVideo::where('youtube_id', 'RFOoItQG9Gg')->first();
        Storage::disk('public')->assertExists([$culte->thumb_large, $culte->thumb_small]);
        $this->assertSame([854, 480], array_slice(getimagesize(Storage::disk('public')->path($culte->thumb_large)), 0, 2));
        $aside = WorshipVideo::where('youtube_id', 'mercredi000')->first();
        $this->assertNull($aside->thumb_large);
        Storage::disk('public')->assertExists($aside->thumb_small);

        // Le membre voit 3 cultes, du plus recent au plus ancien ; la serie de 2 dimanches est reconnue.
        $this->as($this->member());
        $res = $this->getJson('/api/me/cultes')->assertOk();
        $this->assertSame(['RFOoItQG9Gg', 'QexVjy5zRII', 'partie1aaaa'], array_column($res->json('cultes'), 'youtube_id'));
        $this->assertSame(['key' => 'devenir un porteur de gloire', 'size' => 2, 'index' => 2], $res->json('cultes.0.series'));
        $this->assertSame(2, $res->json('cultes.2.parts'));
        $this->assertSame(839 + 6667, $res->json('cultes.2.duration'));
        $this->assertSame('DEVENIR UN PORTEUR DE GLOIRE', $res->json('cultes.0.theme'));
        $this->assertSame('Pasteur Abraham Andebi', $res->json('cultes.0.preacher'));
        $this->assertTrue($res->json('cultes.0.new'));
        $this->assertFalse($res->json('cultes.1.new'), 'plus de 7 jours');
        $this->assertNull($res->json('live'));
        $this->assertStringStartsWith('/storage/cultes/', $res->json('cultes.0.thumb'));
        $this->assertStringNotContainsString('ytimg', $res->getContent(), 'les telephones ne contactent pas YouTube pour les listes');

        // Deuxieme lecture servie par le cache : identique, detail compris.
        $this->assertSame($res->json('cultes'), $this->getJson('/api/me/cultes')->assertOk()->json('cultes'));
        $this->getJson('/api/me/cultes/'.$res->json('cultes.0.id'))->assertOk()->assertJsonPath('culte.theme', 'DEVENIR UN PORTEUR DE GLOIRE');

        // Rien ne change au passage suivant : aucune ecriture, aucune miniature retelechargee.
        $before = WorshipVideo::max('updated_at');
        $again = (new WorshipSync)->run();
        $this->assertSame(0, $again['changed']);
        $this->assertSame(0, $again['thumbs']);
        $this->assertSame($before, WorshipVideo::max('updated_at'));
    }

    public function test_a_youtube_refusal_is_explained_to_the_manager_without_ever_showing_the_key(): void
    {
        Http::fake(['www.googleapis.com/*' => Http::response(['error' => ['code' => 403, 'message' => 'quota', 'errors' => [['reason' => 'quotaExceeded']]]], 403)]);
        $status = (new WorshipSync)->run();
        $this->assertFalse($status['ok']);
        $this->assertSame('Le quota du jour de la clé YouTube est épuisé. Reprise automatique demain.', $status['error']);

        Http::fake(['www.googleapis.com/*' => fn () => throw new ConnectionException('cURL error for https://www.googleapis.com/youtube/v3/channels?key='.self::KEY)]);
        $status = (new WorshipSync)->run();
        $this->assertFalse($status['ok']);
        $this->assertStringNotContainsString(self::KEY, json_encode($status));

        config(['services.youtube.key' => null]);
        $this->assertSame(0, WorshipSync::tick(), 'sans cle, rien n’est demande a YouTube');
    }

    public function test_a_network_failure_on_thumbnails_never_blocks_the_check_and_is_retried_next_time(): void
    {
        $items = [];
        foreach (range(1, 6) as $i) {
            $items[] = $this->item("culte{$i}", "CULTE {$i} | Pasteur X", "2026-11-0{$i}T14:30:00Z");
        }
        $this->channel($items);
        // Miniatures injoignables : la verification aboutit quand meme, et s'arrete apres 3 echecs de suite.
        $tries = 0;
        Http::fake(function (HttpRequest $request) use (&$tries) {
            if (str_contains($request->url(), 'i.ytimg.com')) {
                $tries++;
                throw new ConnectionException('timeout');
            }

            return null;
        });
        $this->channel($items);
        $status = (new WorshipSync)->run(true, 30);
        $this->assertTrue($status['ok']);
        $this->assertSame(0, $status['thumbs']);
        $this->assertSame(3, $tries);
        // Rien n'est marque comme tente : nouvel essai au passage suivant, quand le reseau revient.
        $this->assertSame(6, WorshipVideo::whereNull('thumb_fetched_at')->count());
    }

    /** 28/11 : l'image « maxres » annoncee par YouTube manquait (404) pour deux anciens cultes ; hqdefault existait. */
    public function test_a_missing_high_resolution_thumbnail_falls_back_to_the_standard_one(): void
    {
        $items = [$this->item('ancien00001', 'CULTE ANCIEN | Pasteur X', '2024-11-03T14:30:00Z'),
            $this->item('sansimage01', 'CULTE SANS IMAGE | Pasteur X', '2023-11-05T14:30:00Z')];
        // Ce faux (enregistre avant celui de la chaine) repond pour les images ; la chaine repond pour l'API.
        $jpeg = $this->jpeg();
        $asked = [];
        Http::fake(function (HttpRequest $request) use ($jpeg, &$asked) {
            if (! str_contains($request->url(), 'i.ytimg.com')) {
                return null;
            }
            $asked[] = (string) preg_replace('#^https://i\.ytimg\.com/vi/#', '', $request->url());

            return str_ends_with($request->url(), 'ancien00001/hqdefault.jpg') ? Http::response($jpeg, 200, ['Content-Type' => 'image/jpeg']) : Http::response('', 404);
        });
        $this->channel($items);

        $status = (new WorshipSync)->run(true, 30);
        $this->assertTrue($status['ok']);
        $this->assertSame(1, $status['thumbs']);
        $found = WorshipVideo::where('youtube_id', 'ancien00001')->sole();
        Storage::disk('public')->assertExists([$found->thumb_large, $found->thumb_small]);
        $this->assertSame(['ancien00001/maxresdefault.jpg', 'ancien00001/sddefault.jpg', 'ancien00001/hqdefault.jpg'],
            array_values(array_filter($asked, fn ($u) => str_starts_with($u, 'ancien00001/'))));
        // Aucune image du tout : essai note, nouvel essai le lendemain seulement.
        $none = WorshipVideo::where('youtube_id', 'sansimage01')->sole();
        $this->assertNull($none->thumb_large);
        $this->assertNotNull($none->thumb_fetched_at);
    }

    public function test_a_scheduled_live_deleted_from_youtube_is_no_longer_checked(): void
    {
        WorshipVideo::create($this->row('prevu000000', ['live_status' => 'upcoming']));
        $this->channel([$this->item('RFOoItQG9Gg', 'X', '2026-11-22T14:32:00Z')]);
        (new WorshipSync)->run();
        $gone = WorshipVideo::where('youtube_id', 'prevu000000')->first();
        $this->assertFalse($gone->available);
        $this->assertSame('none', $gone->live_status);
    }

    public function test_the_channel_is_checked_every_5_minutes_on_sunday_morning_and_during_a_live_otherwise_every_hour(): void
    {
        $this->assertSame(3600, WorshipSync::interval(Carbon::parse('2026-11-24 10:00', 'America/Toronto')));
        $this->assertSame(300, WorshipSync::interval(Carbon::parse('2026-11-29 09:20', 'America/Toronto')));
        $this->assertSame(3600, WorshipSync::interval(Carbon::parse('2026-11-29 15:00', 'America/Toronto')));
        WorshipVideo::create($this->row('live0000000', ['live_status' => 'live', 'service_date' => '2026-11-25']));
        $this->assertSame(300, WorshipSync::interval(Carbon::parse('2026-11-25 20:00', 'America/Toronto')));

        // app:tick : une verification, puis rien avant l'heure suivante (un jour de semaine).
        WorshipVideo::query()->delete();
        $this->channel([$this->item('RFOoItQG9Gg', 'X', '2026-11-22T14:32:00Z')]);
        WorshipSync::tick();
        $calls = count(Http::recorded());
        $this->assertGreaterThan(0, $calls);
        Carbon::setTestNow(now()->addMinutes(10));
        WorshipSync::tick();
        $this->assertSame($calls, count(Http::recorded()));
        Carbon::setTestNow(now()->addMinutes(55));
        WorshipSync::tick();
        $this->assertGreaterThan($calls, count(Http::recorded()));

        // Module coupe dans les reglages : plus aucune verification.
        PlatformSettings::update(['module.cultes' => false], null);
        Carbon::setTestNow(now()->addHours(2));
        $calls = count(Http::recorded());
        WorshipSync::tick();
        $this->assertSame($calls, count(Http::recorded()));
    }

    // ---------------------------------------------------------------- membre : liste, direct, lecture

    public function test_the_live_banner_appears_during_a_sunday_live_and_the_player_does_not_track_it(): void
    {
        $live = WorshipVideo::create($this->row('live0000000', ['live_status' => 'live', 'duration_seconds' => null, 'service_date' => '2026-11-29', 'started_at' => now()]));
        WorshipVideo::create($this->row('RFOoItQG9Gg'));
        $this->as($member = $this->member());

        $res = $this->getJson('/api/me/cultes')->assertOk();
        $this->assertSame($live->id, $res->json('live.id'));
        $this->assertFalse($res->json('cultes.0.new'), 'le direct a son bandeau, pas la pastille');
        $this->assertSame($live->id, $this->getJson('/api/me/cultes/latest')->assertOk()->json('culte.id'));
        $this->postJson("/api/me/cultes/videos/{$live->id}/progress", ['position' => 30])->assertStatus(422);
        $this->assertSame(0, WorshipView::count());

        // Upcoming (programme) : jamais affiche.
        WorshipVideo::create($this->row('prevu000000', ['live_status' => 'upcoming']));
        $this->assertCount(2, $this->getJson('/api/me/cultes')->json('cultes'));
    }

    public function test_watching_in_the_app_follows_the_real_playback_and_resumes_at_the_right_part(): void
    {
        $head = WorshipVideo::create($this->row('partie1aaaa', ['duration_seconds' => 600, 'started_at' => '2026-11-22 09:30:00']));
        $part = WorshipVideo::create($this->row('partie2aaaa', ['duration_seconds' => 1200, 'started_at' => '2026-11-22 10:30:00']));
        WorshipSync::regroup();
        $this->as($member = $this->member());

        // Premiere partie regardee en entier (passages reellement lus, comme les exercices).
        $this->postJson("/api/me/cultes/videos/{$head->id}/progress", ['segments' => [], 'position' => 0, 'duration' => 600])->assertOk();
        $this->travelSegments($head, $member, 600);
        $res = $this->getJson('/api/me/cultes')->assertOk();
        $this->assertSame(33, $res->json('cultes.0.watch.percent'));
        $this->assertFalse($res->json('cultes.0.watch.completed'));
        $this->assertSame(['part' => $part->fresh()->id, 'at' => 0], $res->json('cultes.0.watch.resume'), 'reprise au debut de la partie 2');
        $this->assertFalse($res->json('cultes.0.new'));

        // Avance rapide sur la partie 2 : pas comptee comme vue.
        $this->postJson("/api/me/cultes/videos/{$part->id}/progress", ['segments' => [[0, 5]], 'position' => 1190, 'duration' => 1200, 'seeks' => 1, 'skipped' => 1185])->assertOk()
            ->assertJsonPath('video_completed', false);
        $detail = $this->getJson("/api/me/cultes/{$head->id}")->assertOk();
        $this->assertSame([1, 2], array_column($detail->json('parts'), 'number'));
        $this->assertSame(1190, $detail->json('parts.1.watch.resume_at'));

        // Lien vers la partie 2 : le culte entier s'ouvre.
        $this->assertSame($head->id, $this->getJson("/api/me/cultes/{$part->id}")->assertOk()->json('culte.id'));
    }

    // ---------------------------------------------------------------- notes personnelles

    public function test_notes_are_rich_text_saved_while_typing_and_read_by_their_author_only(): void
    {
        $culte = WorshipVideo::create($this->row('RFOoItQG9Gg'));
        $marie = $this->member();
        $paul = $this->member();
        $this->as($marie);

        $doc = ['type' => 'doc', 'content' => [
            ['type' => 'heading', 'attrs' => ['level' => 3], 'content' => [['type' => 'text', 'text' => 'Ce que je retiens']]],
            ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Porter la gloire', 'marks' => [['type' => 'bold'], ['type' => 'link', 'attrs' => ['href' => 'javascript:alert(1)']]]]]],
        ]];
        // Liste fermee de blocs et de styles (comme les devoirs) : un lien est retire, un bloc inconnu refuse.
        $this->putJson("/api/me/cultes/{$culte->id}/note", ['doc' => ['type' => 'doc', 'content' => [['type' => 'iframe', 'attrs' => ['src' => 'https://mal.test']]]]])
            ->assertStatus(422);
        $saved = $this->putJson("/api/me/cultes/{$culte->id}/note", ['doc' => $doc])->assertOk();
        $this->assertStringNotContainsString('javascript', $saved->getContent());
        $this->assertSame("Ce que je retiens\nPorter la gloire", $saved->json('note.text'));
        $this->putJson("/api/me/cultes/{$culte->id}/note", ['doc' => $doc])->assertOk();
        $this->assertSame(1, WorshipNote::count(), 'une seule note par culte');

        $list = $this->getJson('/api/me/cultes')->assertOk();
        $this->assertTrue($list->json('cultes.0.has_note'));
        $this->assertSame(1, $list->json('notes_count'));
        $this->assertSame('Porter la gloire', $this->getJson('/api/me/cultes/notes')->assertOk()->json('notes.0.doc.content.1.content.0.text'));

        // Un autre membre : ni la note, ni son existence.
        $this->as($paul);
        $this->assertNull($this->getJson("/api/me/cultes/{$culte->id}")->assertOk()->json('note'));
        $this->assertSame([], $this->getJson('/api/me/cultes/notes')->assertOk()->json('notes'));
        $this->assertFalse($this->getJson('/api/me/cultes')->json('cultes.0.has_note'));
        $this->assertSame(0, $this->getJson('/api/me/cultes')->json('notes_count'));

        // Trop long : refuse ; vide : la note est effacee.
        $this->as($marie);
        $long = ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => str_repeat('a', 20001)]]]]];
        $this->putJson("/api/me/cultes/{$culte->id}/note", ['doc' => $long])->assertStatus(422);
        $this->putJson("/api/me/cultes/{$culte->id}/note", ['doc' => ['type' => 'doc', 'content' => [['type' => 'paragraph']]]])->assertOk()->assertJsonPath('note', null);
        $this->assertSame(0, WorshipNote::count());

        // Culte inconnu ou ecarte : on ne peut pas y ecrire.
        $aside = WorshipVideo::create($this->row('mercredi000', ['auto_reason' => 'not_sunday']));
        $this->putJson("/api/me/cultes/{$aside->id}/note", ['doc' => $doc])->assertNotFound();
        $this->putJson('/api/me/cultes/999999/note', ['doc' => $doc])->assertNotFound();
    }

    public function test_a_note_is_never_lost_when_the_culte_is_hidden_or_its_first_part_changes(): void
    {
        $head = WorshipVideo::create($this->row('partie1aaaa', ['started_at' => '2026-11-22 09:30:00']));
        $part = WorshipVideo::create($this->row('partie2aaaa', ['started_at' => '2026-11-22 10:30:00']));
        WorshipSync::regroup();
        $this->as($marie = $this->member());
        $this->putJson("/api/me/cultes/{$head->id}/note", ['doc' => $this->doc('Note de Marie')])->assertOk();

        // La premiere partie est masquee : la note suit la partie 2, devenue le culte.
        $head->update(['decision' => 'hidden']);
        WorshipSync::regroup();
        $this->assertSame($part->id, WorshipNote::first()->worship_video_id);
        $this->assertSame('Note de Marie', $this->getJson("/api/me/cultes/{$part->id}")->assertOk()->json('note.text'));

        // Le culte entier est masque : la note reste lisible (et modifiable), sans la video.
        $part->update(['decision' => 'hidden']);
        WorshipSync::regroup();
        $this->assertSame([], $this->getJson('/api/me/cultes')->json('cultes'));
        $show = $this->getJson("/api/me/cultes/{$part->id}")->assertOk();
        $this->assertTrue($show->json('culte.withdrawn'));
        // Meme forme qu'un culte affiche : l'ecran lit watch, series... sans planter (defaut trouve a l'essai du 28/11).
        $this->assertSame(['percent' => 0, 'completed' => false, 'resume' => null], $show->json('culte.watch'));
        $keys = ['id', 'youtube_id', 'date', 'started_at', 'theme', 'preacher', 'title', 'duration', 'parts', 'thumb', 'thumb_large',
            'live', 'embeddable', 'series', 'watch', 'has_note', 'new'];
        $this->assertSame([], array_values(array_diff($keys, array_keys($show->json('culte')))));
        $this->assertSame([], $show->json('parts'));
        $this->assertSame('Note de Marie', $show->json('note.text'));
        $this->assertTrue($this->getJson('/api/me/cultes/notes')->json('notes.0.culte.withdrawn'));
        $this->putJson("/api/me/cultes/{$part->id}/note", ['doc' => $this->doc('Corrigee')])->assertOk();

        // Sans note, un culte masque est introuvable.
        $this->as($this->member());
        $this->getJson("/api/me/cultes/{$part->id}")->assertNotFound();
    }

    // ---------------------------------------------------------------- acces

    public function test_the_module_can_be_switched_off_and_the_platform_manager_has_no_member_space(): void
    {
        $culte = WorshipVideo::create($this->row('RFOoItQG9Gg'));
        $this->as($this->member());
        PlatformSettings::update(['module.cultes' => false], null);
        foreach (['/api/me/cultes', '/api/me/cultes/latest', '/api/me/cultes/notes', "/api/me/cultes/{$culte->id}"] as $uri) {
            $this->getJson($uri)->assertForbidden();
        }
        $home = $this->getJson('/api/me/home?paths[]=/me/cultes/latest')->assertOk();
        $this->assertSame(403, $home->json('responses./me/cultes/latest.status'));

        PlatformSettings::update(['module.cultes' => true], null);
        $this->assertSame($culte->id, $this->getJson('/api/me/home?paths[]=/me/cultes/latest')->json('responses./me/cultes/latest.body.culte.id'));

        $this->as($this->manager());
        $this->getJson('/api/me/cultes')->assertForbidden();
        $this->putJson("/api/me/cultes/{$culte->id}/note", ['doc' => $this->doc('x')])->assertForbidden();
    }

    public function test_only_the_platform_manager_controls_the_automatic_sorting(): void
    {
        $culte = WorshipVideo::create($this->row('RFOoItQG9Gg'));
        $aside = WorshipVideo::create($this->row('mercredi000', ['auto_reason' => 'not_sunday', 'service_date' => '2026-11-18', 'started_at' => '2026-11-18 19:37:00']));
        WorshipNote::create(['user_id' => $this->member()->id, 'worship_video_id' => $culte->id, 'body' => $this->doc('PRIVEE'), 'body_text' => 'PRIVEE']);

        // Pasteur Resident (toutes les permissions) et membre : refuses.
        $pastor = $this->member();
        $pastor->roles()->attach(Role::where('key', 'super_admin')->value('id'));
        foreach ([$pastor, $this->member()] as $user) {
            $this->as($user);
            $this->getJson('/api/admin/cultes')->assertForbidden();
            $this->putJson("/api/admin/cultes/{$aside->id}", ['decision' => 'added'])->assertForbidden();
            $this->postJson('/api/admin/cultes/sync')->assertForbidden();
        }

        $this->as($this->manager());
        $res = $this->getJson('/api/admin/cultes')->assertOk();
        $this->assertSame(['shown', 'set_aside'], array_column($res->json('videos'), 'state'));
        $this->assertSame('Pas un dimanche', $res->json('videos.1.reason'));
        $this->assertTrue($res->json('status.configured'));
        $this->assertStringNotContainsString(self::KEY, $res->getContent());
        $this->assertStringNotContainsString('PRIVEE', $res->getContent(), 'jamais les notes des membres');

        // Ajouter la video du mercredi, masquer le culte, revenir a la regle.
        $this->putJson("/api/admin/cultes/{$aside->id}", ['decision' => 'added'])->assertOk()->assertJsonPath('video.state', 'shown');
        $this->putJson("/api/admin/cultes/{$culte->id}", ['decision' => 'hidden'])->assertOk()->assertJsonPath('video.state', 'hidden');
        $this->as($this->member());
        $this->assertSame(['mercredi000'], array_column($this->getJson('/api/me/cultes')->json('cultes'), 'youtube_id'));
        $this->as($this->manager());
        $this->putJson("/api/admin/cultes/{$culte->id}", ['decision' => null])->assertOk()->assertJsonPath('video.state', 'shown');
        $this->putJson("/api/admin/cultes/{$aside->id}", ['decision' => 'bidon'])->assertStatus(422);

        // Ajout a la main par lien YouTube.
        $this->channel([$this->item('V8nRncD_Xvg', 'SPECIAL | Pasteur X', '2026-11-12T23:00:00Z', 'PT1H')]);
        $this->postJson('/api/admin/cultes', ['url' => 'https://exemple.test/watch?v=V8nRncD_Xvg'])->assertStatus(422);
        $this->postJson('/api/admin/cultes', ['url' => 'https://youtu.be/V8nRncD_Xvg'])->assertCreated()
            ->assertJsonPath('video.state', 'shown')->assertJsonPath('video.source', 'manual');
        $this->postJson('/api/admin/cultes/sync')->assertOk()->assertJsonPath('status.last.ok', true);
    }

    // ---------------------------------------------------------------- outils

    /** Fausse API YouTube : la chaine, sa liste de videos, leurs details et des miniatures JPEG. */
    private function channel(array $items): void
    {
        foreach ($items as $item) {
            $this->api[$item['id']] = $item;
        }
        $jpeg = $this->jpeg();
        Http::fake(function (HttpRequest $request) use ($jpeg) {
            $url = $request->url();
            if (str_contains($url, 'i.ytimg.com')) {
                return Http::response($jpeg, 200, ['Content-Type' => 'image/jpeg']);
            }
            parse_str((string) parse_url($url, PHP_URL_QUERY), $q);
            $this->assertSame(self::KEY, $q['key'] ?? null);
            if (str_contains($url, '/channels')) {
                return Http::response(['items' => [['id' => 'UCy99K69O9BklRKZ67WbVKZg', 'contentDetails' => ['relatedPlaylists' => ['uploads' => 'UUy99K69O9BklRKZ67WbVKZg']]]]]);
            }
            if (str_contains($url, '/playlistItems')) {
                return Http::response(['items' => array_map(fn ($id) => ['contentDetails' => ['videoId' => $id]], array_keys($this->api))]);
            }
            if (str_contains($url, '/videos')) {
                $ids = explode(',', (string) ($q['id'] ?? ''));

                return Http::response(['items' => array_values(array_filter(array_map(fn ($id) => $this->api[$id] ?? null, $ids)))]);
            }

            return Http::response([], 404);
        });
    }

    private function item(string $id, string $title, ?string $start, string $duration = 'PT2H', string $broadcast = 'none', ?string $publishedAt = null): array
    {
        $id = str_pad($id, 11, '0');

        return array_filter([
            'id' => $id,
            'snippet' => [
                'title' => $title,
                'publishedAt' => $publishedAt ?? $start ?? '2026-11-22T15:00:00Z',
                'liveBroadcastContent' => $broadcast,
                'thumbnails' => ['maxres' => ['url' => "https://i.ytimg.com/vi/{$id}/maxresdefault.jpg"]],
            ],
            'liveStreamingDetails' => $start ? ['actualStartTime' => $start] : null,
            'contentDetails' => ['duration' => $duration],
            'status' => ['embeddable' => true],
        ], fn ($v) => $v !== null);
    }

    /** @return array<string, mixed> */
    private function row(string $id, array $extra = []): array
    {
        return $extra + [
            'youtube_id' => $id, 'title' => 'DEVENIR UN PORTEUR DE GLOIRE | Pasteur Abraham Andebi', 'theme' => 'DEVENIR UN PORTEUR DE GLOIRE',
            'preacher' => 'Pasteur Abraham Andebi', 'series_key' => 'devenir un porteur de gloire', 'started_at' => '2026-11-22 09:32:00',
            'service_date' => '2026-11-22', 'duration_seconds' => 7200, 'was_live' => true,
        ];
    }

    private function travelSegments(WorshipVideo $video, User $member, int $seconds): void
    {
        // Lecture continue, signal toutes les 60 s (le serveur refuse plus de lecture que le temps ecoule).
        for ($t = 0; $t < $seconds; $t += 60) {
            Carbon::setTestNow(now()->addSeconds(60));
            $this->postJson("/api/me/cultes/videos/{$video->id}/progress", ['segments' => [[$t, min($seconds, $t + 60)]], 'position' => min($seconds, $t + 60), 'duration' => $seconds])->assertOk();
        }
    }

    private function doc(string $text): array
    {
        return ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => $text]]]]];
    }

    private function jpeg(): string
    {
        $image = imagecreatetruecolor(1280, 720);
        imagefill($image, 0, 0, imagecolorallocate($image, 200, 120, 30));
        ob_start();
        imagejpeg($image, null, 80);

        return (string) ob_get_clean();
    }

    private function member(): User
    {
        $n = ++$this->n;
        $user = User::create(['phone' => '+1418558'.str_pad((string) $n, 4, '0', STR_PAD_LEFT), 'last_login_at' => now(),
            'activity_status' => 'active', 'approval_status' => User::APPROVED]);
        Profile::create(['user_id' => $user->id, 'first_name' => 'M'.$n, 'last_name' => 'T', 'gender' => 'femme', 'is_completed' => true, 'tribe_id' => $this->tribe->id]);
        $user->roles()->attach(Role::where('key', 'fidele')->value('id'));

        return $user;
    }

    private function manager(): User
    {
        return User::where('phone', '+22893471703')->whereNotNull('platform_manager_at')->first()
            ?? PlatformManager::activate('+22893471703')[0];
    }

    private function as(User $user): void
    {
        Sanctum::actingAs($user->fresh());
    }
}
