// Token-based auth helpers. The JWT from /api/auth/login is kept in localStorage
// and sent as "Authorization: Bearer <token>" on every API request.
(function () {
  var TOKEN_KEY = 'authToken';
  var USER_KEY = 'authUser';

  var Auth = {
    getToken: function () {
      return localStorage.getItem(TOKEN_KEY);
    },
    getUser: function () {
      try {
        return JSON.parse(localStorage.getItem(USER_KEY) || 'null');
      } catch (e) {
        return null;
      }
    },
    save: function (token, user) {
      localStorage.setItem(TOKEN_KEY, token);
      Auth.setUser(user);
    },
    // Stores the user and mirrors the display name into userNickname (read by the 3D game).
    setUser: function (user) {
      localStorage.setItem(USER_KEY, JSON.stringify(user || null));
      if (user) localStorage.setItem('userNickname', Auth.displayName());
    },
    // The name shown in lobby, matches and rooms. Set on the settings page.
    displayName: function () {
      var user = Auth.getUser();
      return (user && (user.displayName || user.name)) || '';
    },
    clear: function () {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    },
    logout: function () {
      Auth.clear();
      location.href = 'login.html';
    }
  };
  window.Auth = Auth;

  // options.noRedirect: keep the caller in control on 401 (used by login/register).
  window.apiFetch = async function (path, options) {
    options = options || {};
    var headers = Object.assign({ 'Content-Type': 'application/json' }, options.headers || {});
    var token = Auth.getToken();
    if (token) headers.Authorization = 'Bearer ' + token;

    var res = await fetch(window.API_BASE + path, Object.assign({}, options, { headers: headers }));
    var data = await res.json().catch(function () { return {}; });

    if (res.status === 401 && !options.noRedirect) {
      Auth.clear();
      location.href = 'login.html';
      throw new Error(data.error || 'Giriş gerekli.');
    }
    if (!res.ok) throw new Error(data.error || 'İstek başarısız oldu.');
    return data;
  };

  // Resolves with the current user, or redirects to login and resolves null.
  window.requireLogin = async function () {
    if (!Auth.getToken()) {
      location.replace('login.html');
      return null;
    }
    try {
      var data = await apiFetch('/api/auth/me');
      Auth.setUser(data.user);
      return data.user;
    } catch (e) {
      return null;
    }
  };
})();
