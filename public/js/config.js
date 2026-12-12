// Resolves the API origin. In a browser it is the page origin. In a native
// Capacitor shell the pages are not served by the API, so the server address
// comes from localStorage ('apiBase') or the default below.
(function () {
  var DEFAULT_NATIVE_API = 'https://gamebler.xyz';
  var isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  var stored = localStorage.getItem('apiBase');
  window.API_BASE = (stored || (isNative ? DEFAULT_NATIVE_API : location.origin)).replace(/\/+$/, '');
  // Socket.IO client is served by the API server itself.
  document.write('<script src="' + window.API_BASE + '/socket.io/socket.io.js"><\/script>');
})();
