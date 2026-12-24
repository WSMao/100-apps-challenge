/**
 * A stand-in for https://www.youtube.com/iframe_api with the part of the documented
 * IFrame Player API the app uses. It shows nothing, but keeps time while it plays, and like the
 * real one it starts playing when sought before the first play.
 */
export const fakeYouTubeApi = `
window.YT = {
  Player: function (element, options) {
    var state = { videoId: options.videoId, time: 0, state: 5, rate: 1, muted: false, events: options.events };
    window.fakeYouTube = state;
    var frame = document.createElement('div');
    frame.setAttribute('data-testid', 'youtube-player');
    frame.textContent = 'YouTube ' + options.videoId;
    element.replaceWith(frame);
    var enter = function (next) {
      state.state = next;
      setTimeout(function () { options.events.onStateChange({ data: next }); }, 0);
    };
    state.enter = enter;
    // The first play passes through "unstarted" on its way.
    var start = function () {
      if (state.state !== 5) return enter(1);
      enter(-1);
      setTimeout(function () { enter(1); }, 60);
    };
    var clock = setInterval(function () { if (state.state === 1) state.time = Math.min(30, state.time + 0.05 * state.rate); }, 50);
    this.getCurrentTime = function () { return state.time; };
    this.getDuration = function () { return 30; };
    this.getPlayerState = function () { return state.state; };
    this.seekTo = function (seconds) { state.time = Math.max(0, seconds); if (state.state === 5) start(); };
    this.playVideo = start;
    this.pauseVideo = function () { enter(2); };
    this.setPlaybackRate = function (rate) { state.rate = rate; };
    this.mute = function () { state.muted = true; };
    this.unMute = function () { state.muted = false; };
    this.destroy = function () { clearInterval(clock); frame.remove(); };
    setTimeout(function () { options.events.onReady(); }, 0);
  },
};
window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();
`;
