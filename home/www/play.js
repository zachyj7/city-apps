// The player on each game page. The game only loads when someone presses Play (so the page itself stays light),
// inside a frame that may use the camera, microphone and full screen. On phones the frame would be cramped,
// so Play opens the game on its own page instead.
const stage = document.querySelector('.stage');
if (stage) {
  const src = stage.dataset.src;
  const poster = stage.querySelector('.poster');
  const small = () => matchMedia('(max-width: 700px), (pointer: coarse) and (max-height: 500px)').matches;
  let frame = null;

  const start = () => {
    if (small()) { location.href = src; return; }
    if (frame) return;
    frame = document.createElement('iframe');
    frame.src = src;
    frame.title = stage.dataset.title || 'Game';
    frame.allow = 'camera; microphone; autoplay; fullscreen; gamepad; clipboard-write; screen-wake-lock';
    frame.allowFullscreen = true;
    stage.appendChild(frame);
    poster.remove();
    frame.focus();
  };
  poster.querySelector('button').addEventListener('click', start);

  document.querySelector('[data-act=full]')?.addEventListener('click', () => {
    start();
    if (!frame) return;
    (stage.requestFullscreen || stage.webkitRequestFullscreen)?.call(stage);
  });
  document.querySelector('[data-act=restart]')?.addEventListener('click', () => {
    if (frame) frame.src = src; else start();
  });
}
