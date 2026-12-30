<?php
require __DIR__ . '/../session_bootstrap.php';
$pageTitle = 'American Dartball';
$username = $_SESSION['username'] ?? null;
$isAuthenticated = isset($_SESSION['user_id']);
$extraHead = '<link rel="stylesheet" href="' . htmlspecialchars(portal_asset_url('/americanDartball/styles.css'), ENT_QUOTES, 'UTF-8') . '">';
include __DIR__ . '/../header.php';
?>
<div id="americanDartballApp" class="dartball-app">
  <header class="dartball-heading"><h1>American Dartball</h1></header>
  <div id="status" class="dartball-board-status">Board-Status: Verbinde…</div>
  <section class="dartball-storage" aria-label="Spielsteuerung">
    <?php if ($isAuthenticated): ?><button id="newGameBtn" type="button">Neues Spiel</button><?php endif; ?>
    <button id="resetBtn" type="button">Spiel zurücksetzen</button>
    <button id="coinFlipBtn" type="button">Münzwurf</button>
    <?php if ($isAuthenticated): ?>
    <button id="toggleStorageBtn" type="button">Speichern aktivieren</button>
    <button id="loadGamesBtn" type="button">Speicherstände</button>
    <span id="saveStateInfo">Lokales Spiel aktiv.</span>
    <?php endif; ?>
  </section>
  <?php if ($isAuthenticated): ?>
  <section id="savedGamesPanel" class="dartball-saved" hidden>
    <div><input id="saveNameInput" type="text" maxlength="160" placeholder="Speicherstandname"><button id="renameSaveBtn" type="button">Umbenennen</button></div>
    <ul id="savedGamesList"></ul>
  </section>
  <?php endif; ?>
  <section class="dartball-play">
    <aside class="target-panel"><div class="throw-controls"><div class="dartboard-input" role="group" aria-label="Virtuelle Dartscheibe"><svg id="dartboardSvg" class="dartboard-svg" viewBox="0 0 500 500" role="group" aria-label="Dartscheibe"></svg></div></div></aside>
    <section class="scoreboard" aria-label="Spielstand">
      <div id="orangeScorePanel" class="team-score team-orange"><span>TEAM ORANGE</span><strong id="orangeScore">0</strong></div>
      <div class="match-clock">
        <span id="halfLabel">Quarter 1</span><strong id="clock">15:00</strong><span id="matchStatus">Bereit</span>
        <div class="clock-controls">
          <button id="timeoutBtn" type="button" disabled>Timeout</button>
          <div class="time-adjust-controls" aria-label="Zeitkorrektur">
            <button type="button" data-time-adjust="-30">−30 s</button><button type="button" data-time-adjust="-5">−5 s</button><button type="button" data-time-adjust="5">+5 s</button><button type="button" data-time-adjust="30">+30 s</button>
          </div>
          <label class="custom-time-adjust">Zeitkorrektur (Sek.) <input id="customTimeAdjust" type="number" step="1" value="0"><button id="applyTimeAdjustBtn" type="button">Anwenden</button></label>
        </div>
      </div>
      <div id="blueScorePanel" class="team-score team-blue"><span>TEAM BLAU</span><strong id="blueScore">0</strong></div>
    </section>
    <section class="ticker-panel" aria-label="Spielverlauf">
      <div id="possessionBanner" class="possession-banner">Münzwurf erforderlich</div>
      <ol id="eventTicker" class="event-ticker" aria-live="polite"><li class="ticker-empty">Der Spielverlauf erscheint hier.</li></ol>
    </section>
  </section>
  <section id="coinFlipPanel" class="adb-action-panel" aria-labelledby="coinFlipTitle" hidden>
    <div class="adb-action-card">
      <span class="adb-action-kicker">Münzwurf</span>
      <h2 id="coinFlipTitle">Ergebnis bestimmen</h2>
      <p id="coinFlipResult">Welches Team hat die Münze gewonnen? Anschließend treffen beide Teams ihre Entscheidungen.</p>
      <fieldset>
        <legend>Gewinner des Münzwurfs</legend>
        <div class="adb-choice-grid">
          <button type="button" data-coin-winner="orange">Team Orange</button>
          <button type="button" data-coin-winner="blue">Team Blau</button>
        </div>
      </fieldset>
      <fieldset>
        <legend id="coinReceiveLegend">Gewinnerteam entscheidet</legend>
        <div class="adb-choice-grid" id="coinReceiveChoices">
          <button type="button" data-coin-choice="receive">Opening-Kickoff empfangen</button>
          <button type="button" data-coin-choice="kick">Erstes Kickoff ausführen</button>
        </div>
      </fieldset>
      <fieldset>
        <legend id="coinGoalLegend">Verliererteam wählt die Goal-Line</legend>
        <div class="adb-choice-grid">
          <button type="button" data-coin-choice="goal11">Auf die 11 angreifen (eigene 0-Yard-Linie ist die 6)</button>
          <button type="button" data-coin-choice="goal6">Auf die 6 angreifen (eigene 0-Yard-Linie ist die 11)</button>
        </div>
      </fieldset>
      <button id="confirmCoinFlipBtn" class="adb-confirm-button" type="button" disabled>Auswahl bestätigen</button>
    </div>
  </section>
</div>
<script>
window.AMERICAN_DARTBALL_APP={isAuthenticated:<?= $isAuthenticated?'true':'false';?>,userId:<?= isset($_SESSION['user_id'])?(int)$_SESSION['user_id']:'null';?>,username:<?= json_encode((string)($username??''),JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES);?>,csrfToken:<?= json_encode((string)($_SESSION['csrf_token']??''),JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES);?>};
</script>
<script src="<?= htmlspecialchars(portal_asset_url('/americanDartball/script.js'),ENT_QUOTES,'UTF-8'); ?>"></script>
<script>document.addEventListener('DOMContentLoaded',()=>{fetch('/scolia-config.php',{cache:'no-store'}).then(r=>r.json()).then(d=>{window.SCOLIA_CONFIG={serialNumber:d.serialNumber||'',accessToken:d.accessToken||''};initAmericanDartballScolia();}).catch(()=>{window.SCOLIA_CONFIG={serialNumber:'',accessToken:''};initAmericanDartballScolia();});});</script>
<?php include __DIR__ . '/../footer.php'; ?>
