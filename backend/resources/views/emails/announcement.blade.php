@extends('emails.layout')

{{-- Annonce de nouveautes a tous les membres (envoyee une fois, apres l'accord du pasteur sur l'apercu). --}}
@section('title', $title)
@section('preheader', $preheader)
@section('kicker', 'My vasesdhonneur')
@section('heading', 'Bonjour'.($firstName ? ' '.$firstName : '').',')

@section('content')
  <p class="c-t" style="margin:0 0 18px; color:#44524f;">{{ $intro }}</p>

  @foreach ($items as $item)
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="c-tint" bgcolor="#eef6f4" style="margin:0 0 12px; background:#eef6f4; border-radius:14px;">
      <tr>
        <td style="padding:14px 18px; font-family:Arial,Helvetica,sans-serif; font-size:14px; line-height:1.5;">
          <strong class="c-h" style="color:#0d3f3a; font-size:15px;">{{ $item['title'] }}</strong>
          <div class="c-t" style="color:#44524f; margin-top:4px;">{{ $item['text'] }}</div>
        </td>
      </tr>
    </table>
  @endforeach

  <div style="height:8px; line-height:8px;">&nbsp;</div>
  @include('emails.partials.button', ['url' => $url, 'label' => 'Ouvrir mon espace'])
@endsection
