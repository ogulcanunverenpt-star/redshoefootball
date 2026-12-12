// 1v1 lobby: presence list, invites, redirect to the arena, and encrypted lobby chat.
(async function () {
  var user = await requireLogin();
  if (!user) return;

  var CHAT_ROOM = 'lobby';
  var CHAT_MAX_CIPHER = 4096;
  var CHAT_MIN_INTERVAL_MS = 150;

  var socket = io(window.API_BASE, { transports: ['polling', 'websocket'] });
  var statusText = document.getElementById('statusText');
  var playerList = document.getElementById('playerList');
  var emptyText = document.getElementById('emptyText');
  var inviteBox = document.getElementById('inviteBox');
  var inviteText = document.getElementById('inviteText');
  var acceptBtn = document.getElementById('acceptBtn');
  var declineBtn = document.getElementById('declineBtn');
  var chatLog = document.getElementById('chatLog');
  var chatForm = document.getElementById('chatForm');
  var chatInput = document.getElementById('chatInput');
  var chatSend = document.getElementById('chatSend');
  var pendingInvite = null;
  // Set by the server on chat_ready; users never type it.
  var chatPassphrase = '';
  var lastSentAt = 0;

  // Derived key: SHA1(room) + passphrase, the same scheme cryptalk uses.
  function chatKey() {
    return CryptoJS.SHA1(CHAT_ROOM).toString() + chatPassphrase;
  }

  function setStatus(message) {
    statusText.textContent = message || '';
  }

  function hideInvite() {
    pendingInvite = null;
    inviteBox.classList.add('d-none');
  }

  function renderPlayers(players) {
    playerList.textContent = '';
    var others = players.filter(function (p) { return p.id !== socket.id; });
    emptyText.classList.toggle('d-none', others.length > 0);

    others.forEach(function (player) {
      var row = document.createElement('li');
      row.className = 'pn-list-item d-flex justify-content-between align-items-center gap-2 py-2';

      var name = document.createElement('span');
      name.textContent = player.name + (player.busy ? ' (maçta)' : '');

      var button = document.createElement('button');
      button.className = 'btn pn-btn btn-sm';
      button.textContent = 'Davet Et';
      button.disabled = player.busy;
      button.addEventListener('click', function () {
        socket.emit('lobby_invite', player.id);
        setStatus(player.name + ' oyuncusuna davet gönderildi.');
      });

      row.appendChild(name);
      row.appendChild(button);
      playerList.appendChild(row);
    });
  }

  function appendChatLine(who, text, isError) {
    var line = document.createElement('div');
    line.className = 'chat-msg' + (isError ? ' err' : '');

    var time = new Date();
    var when = document.createElement('span');
    when.className = 'when';
    when.textContent = time.getHours().toString().padStart(2, '0') + ':' + time.getMinutes().toString().padStart(2, '0');

    if (who) {
      var label = document.createElement('span');
      label.className = 'who';
      label.textContent = who;
      line.appendChild(label);
    }
    var body = document.createElement('span');
    body.className = 'text';
    body.textContent = text;
    line.appendChild(body);
    line.appendChild(when);

    chatLog.appendChild(line);
    chatLog.scrollTop = chatLog.scrollHeight;
  }

  function setChatEnabled(enabled) {
    chatInput.disabled = !enabled;
    chatSend.disabled = !enabled;
  }

  // The nick is always the account's display name; users cannot type their own.
  function accountNick() {
    return Auth.displayName() || (user && (user.displayName || user.name)) || 'Oyuncu';
  }

  function decryptChat(ciphertext) {
    try {
      var plain = CryptoJS.AES.decrypt(ciphertext, chatKey()).toString(CryptoJS.enc.Utf8);
      if (!plain) throw new Error('empty');
      var data = JSON.parse(plain);
      return { nick: String(data.nick || 'Oyuncu'), msg: String(data.msg || '') };
    } catch (e) {
      return null;
    }
  }

  chatForm.addEventListener('submit', function (event) {
    event.preventDefault();
    var text = chatInput.value.trim();
    if (!text || !chatPassphrase) return;

    var now = Date.now();
    if (now - lastSentAt < CHAT_MIN_INTERVAL_MS) return;

    var payload = JSON.stringify({ nick: accountNick(), msg: text });
    var ciphertext = CryptoJS.AES.encrypt(payload, chatKey()).toString();
    if (ciphertext.length > CHAT_MAX_CIPHER) {
      appendChatLine('', 'Mesaj çok uzun.', true);
      return;
    }

    lastSentAt = now;
    socket.emit('chat_send', ciphertext);
    appendChatLine(accountNick(), text, false);
    chatInput.value = '';
  });

  socket.on('connect', function () {
    socket.emit('lobby_join', { token: Auth.getToken() });
    socket.emit('chat_join', { token: Auth.getToken() });
    setStatus('Lobiye bağlandın.');
  });
  socket.on('disconnect', function () {
    setStatus('Bağlantı koptu, yeniden bağlanılıyor...');
  });
  socket.on('lobby_users', renderPlayers);
  socket.on('lobby_error', setStatus);

  socket.on('chat_ready', function (data) {
    chatPassphrase = (data && data.passphrase) || '';
    setChatEnabled(!!chatPassphrase);
  });
  socket.on('chat_message', function (data) {
    var decoded = data && decryptChat(data.ciphertext);
    if (!decoded) {
      appendChatLine('', 'Şifreli mesaj çözülemedi (parola farklı olabilir).', true);
      return;
    }
    appendChatLine(decoded.nick, decoded.msg, false);
  });

  socket.on('invite_received', function (invite) {
    pendingInvite = invite;
    inviteText.textContent = invite.fromName + ' seni 1v1 maça davet etti.';
    inviteBox.classList.remove('d-none');
  });
  socket.on('invite_declined', function () {
    setStatus('Davetin reddedildi.');
  });
  socket.on('invite_cancelled', function () {
    hideInvite();
    setStatus('Davet iptal edildi.');
  });
  socket.on('match_ended', function () {
    setStatus('Maç bitti.');
  });
  socket.on('match_start', function (data) {
    setStatus('Maç başlıyor...');
    location.href = window.API_BASE + data.url;
  });

  acceptBtn.addEventListener('click', function () {
    if (!pendingInvite) return;
    socket.emit('match_respond', { matchId: pendingInvite.matchId, accept: true });
    hideInvite();
    setStatus('Maç hazırlanıyor...');
  });
  declineBtn.addEventListener('click', function () {
    if (!pendingInvite) return;
    socket.emit('match_respond', { matchId: pendingInvite.matchId, accept: false });
    hideInvite();
  });
})();
