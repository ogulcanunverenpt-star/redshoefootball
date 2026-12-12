// Video room directory: lists active rooms from /api/rooms and opens room.html?id=...
(async function () {
  var user = await requireLogin();
  if (!user) return;

  var roomIdInput = document.getElementById('roomIdInput');
  var container = document.getElementById('activeRoomsContainer');

  // The display name comes from settings; it is not editable here.
  document.getElementById('displayNameLabel').textContent = Auth.displayName() || user.name;

  function roomUrl(roomId, host) {
    var query = '?id=' + encodeURIComponent(roomId);
    return (host ? 'https://' + host : '') + '/room.html' + query;
  }

  function card(room) {
    var col = document.createElement('div');
    col.className = 'col-12 col-md-6 col-lg-4';

    var box = document.createElement('div');
    box.className = 'pn-card p-4 h-100 d-flex flex-column';

    var title = document.createElement('h3');
    title.className = 'fs-4 fw-bold text-truncate';
    title.textContent = room.roomId;

    var meta = document.createElement('p');
    meta.className = 'pn-subtitle mb-3';
    meta.textContent = (room.participantCount || 0) + ' kişi · ' + (room.hostNode || 'yerel');

    var link = document.createElement('a');
    link.className = 'btn pn-btn mt-auto';
    link.textContent = 'Odaya Katıl';
    link.href = roomUrl(room.roomId, room.isRemote ? room.hostNode : null);

    box.appendChild(title);
    box.appendChild(meta);
    box.appendChild(link);
    col.appendChild(box);
    return col;
  }

  async function loadRooms() {
    try {
      var rooms = await apiFetch('/api/rooms');
      container.textContent = '';
      if (!rooms.length) {
        var empty = document.createElement('p');
        empty.className = 'pn-subtitle';
        empty.textContent = 'Şu anda aktif oda yok. Yukarıdan yeni bir oda oluşturabilirsin.';
        container.appendChild(empty);
        return;
      }
      rooms.forEach(function (room) { container.appendChild(card(room)); });
    } catch (err) {
      container.textContent = err.message;
    }
  }

  document.getElementById('refreshBtn').addEventListener('click', loadRooms);
  document.getElementById('randomIdBtn').addEventListener('click', function () {
    roomIdInput.value = 'room-' + Math.random().toString(36).substring(2, 8);
  });
  document.getElementById('joinRoomForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var roomId = roomIdInput.value.trim();
    if (!roomId) return;
    location.href = roomUrl(roomId, null);
  });

  loadRooms();
  setInterval(loadRooms, 5000);
})();
