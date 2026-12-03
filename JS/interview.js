const requestBtn = document.getElementById('requestBtn');
if (requestBtn) {
  const consent = document.getElementById('consent');
  const status = document.getElementById('status');
  requestBtn.onclick = () => {
    if (!document.getElementById('name').value.trim()) {
      status.textContent = 'Please enter your name.';
      return;
    }
    consent.hidden = false;
  };
  document.getElementById('cancelBtn').onclick = () => {
    consent.hidden = true;
    status.textContent = 'You must accept the recording notice to join.';
  };
  document.getElementById('acceptBtn').onclick = () => {
    consent.hidden = true;
    status.textContent = 'Request sent. Waiting for Agency approval (demo only).';
  };
}
