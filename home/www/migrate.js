// One-time move of saves from the old address (zachyj7.github.io/city-apps/) to games.thezachjensen.com.
// Browsers keep saves (localStorage) per address, and every game shares one address, so a single trip moves
// all of them. On a device's first visit here, this sends the browser to a bridge page on the old address
// (zachyj7.github.io/migrate.html, from the zachyj7.github.io repository), which reads that device's saves
// and comes straight back with them in the part of the link after '#' (never sent to any server).
// The Pages workflow adds this script at the top of every page so it runs before a game reads its save.
(function () {
  var HOST = 'games.thezachjensen.com';
  var BRIDGE = 'https://zachyj7.github.io/migrate.html';
  var DONE = 'cityapps-migrated', TRIP = 'cityapps-migrating', TAG = '#cityapps-migrate=';
  if (location.hostname !== HOST) return;
  try {
    if (localStorage.getItem(DONE)) return;
    var h = location.hash;
    // Only take saves back from a trip this tab started: otherwise any link with this tag could plant saves
    // on someone's first visit. (sessionStorage is per tab, and the bridge page can't set it here.)
    if (h.indexOf(TAG) === 0 && !sessionStorage.getItem(TRIP)) {
      history.replaceState(null, '', location.pathname + location.search);
      h = '';
    }
    if (h.indexOf(TAG) === 0) {
      var data = JSON.parse(decodeURIComponent(h.slice(TAG.length)));
      for (var k in data) if (Object.prototype.hasOwnProperty.call(data, k) && typeof data[k] === 'string') localStorage.setItem(k, data[k]);
      localStorage.setItem(DONE, String(Date.now()));
      history.replaceState(null, '', location.pathname + location.search);
      return;
    }
    // Back from the bridge with nothing (or it isn't there): don't go round again.
    if (sessionStorage.getItem(TRIP)) { localStorage.setItem(DONE, 'none'); return; }
    sessionStorage.setItem(TRIP, '1');
    location.replace(BRIDGE + '#' + encodeURIComponent(location.origin + location.pathname + location.search));
    // The game may start for a moment before we leave (stopping the page would also cancel the trip). Anything
    // it saves meanwhile is overwritten by the saves that come back.
    document.documentElement.style.visibility = 'hidden';
  } catch (e) {
    try { localStorage.setItem(DONE, 'error'); } catch (e2) { /* storage blocked: nothing to move */ }
  }
})();
