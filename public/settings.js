// Settings: lets the user choose the display name used in lobby, matches and video rooms.
(async function () {
  var user = await requireLogin();
  if (!user) return;

  var form = document.getElementById('profileForm');
  var input = document.getElementById('displayName');
  var statusText = document.getElementById('statusText');
  var saveBtn = document.getElementById('saveBtn');

  document.getElementById('accountName').textContent = user.name;
  input.value = user.displayName || user.name;

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    var displayName = input.value.trim();
    if (displayName.length < 2 || displayName.length > 20) {
      statusText.textContent = 'Ad 2-20 karakter olmalı.';
      return;
    }

    saveBtn.disabled = true;
    statusText.textContent = 'Kaydediliyor...';
    try {
      var data = await apiFetch('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ displayName: displayName })
      });
      Auth.setUser(data.user);
      input.value = data.user.displayName;
      statusText.textContent = 'Kaydedildi.';
    } catch (err) {
      statusText.textContent = err.message;
    } finally {
      saveBtn.disabled = false;
    }
  });
})();
