/**
 * A stand-in for https://www.youtube.com/iframe_api with the part of the documented
 * IFrame Player API the app uses. It plays nothing; a test sets the time or raises an error.
 */
export const fakeYouTubeApi = `
window.YT = {
  Player: function (element, options) {
    var state = { videoId: options.videoId, time: 0, destroyed: false, events: options.events };
    window.fakeYouTube = state;
    var frame = document.createElement('div');
    frame.setAttribute('data-testid', 'youtube-player');
    frame.textContent = 'YouTube ' + options.videoId;
    element.replaceWith(frame);
    this.getCurrentTime = function () { return state.time; };
    this.getDuration = function () { return 30; };
    this.seekTo = function (seconds) { state.time = Math.max(0, seconds); };
    this.destroy = function () { state.destroyed = true; frame.remove(); };
    setTimeout(function () { options.events.onReady && options.events.onReady(); }, 0);
  },
};
window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();
`;
