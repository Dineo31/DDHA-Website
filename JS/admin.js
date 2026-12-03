const form = document.getElementById('loginForm');
if (form) {
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    document.getElementById('message').textContent =
      'Login will be connected in Phase 2.';
  });
}
