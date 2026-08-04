// Lightweight auth handler for separate login/register pages
(function(){
  function $(id){return document.getElementById(id);} 

  const loginSubmit = $('login-submit');
  const registerSubmit = $('register-submit');
  const forgotSubmit = $('forgot-submit');
  const authErrorBoxes = document.querySelectorAll('#auth-error');
  const roleInputs = document.querySelectorAll('input[name="register-role"]');

  function showError(msg){
    authErrorBoxes.forEach(b => { b.textContent = msg; b.style.display = msg ? 'block' : 'none'; });
  }

  function setFieldError(fieldId, msg){
    const el = document.getElementById(fieldId + '-error');
    if(!el) return;
    el.textContent = msg || '';
    el.style.display = msg ? 'block' : 'none';
  }

  function clearFieldErrors(){
    document.querySelectorAll('.field-error').forEach(e=>{ e.textContent=''; e.style.display='none'; });
  }

  async function doLogin(){
    showError('');
    clearFieldErrors();
    const email = ($('login-email') && $('login-email').value || '').trim();
    const password = ($('login-password') && $('login-password').value || '').trim();
    const remember = ($('remember-me') && $('remember-me').checked) || false;
    let hasErr = false;
    if(!email){ setFieldError('login-email','Correo es obligatorio.'); hasErr = true; }
    if(!password){ setFieldError('login-password','Contraseña es obligatoria.'); hasErr = true; }
    if(hasErr) return;

    try{
      const res = await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});
      const data = await res.json();
      if(!res.ok) return showError(data.detail || 'Credenciales inválidas.');
      if(data.user?.token){
        if(remember) window.localStorage.setItem('avresolutions_token', data.user.token);
        else window.sessionStorage.setItem('avresolutions_token', data.user.token);
      }
      window.location.href = data.user?.role === 'medico' ? '/doctor.html' : '/';
    }catch(e){ showError('Error de red. Intenta de nuevo.'); }
  }

  function selectedRole(){
    return document.querySelector('input[name="register-role"]:checked')?.value || 'paciente';
  }

  function updateDoctorCodeVisibility(){
    const codeField = $('doctor-code-field');
    const codeInput = $('register-code');
    const isDoctor = selectedRole() === 'medico';
    if(codeField) codeField.classList.toggle('auth-hidden', !isDoctor);
    if(codeInput && !isDoctor) {
      codeInput.value = '';
      setFieldError('register-code', '');
    }
  }

  function validateRegister(name,email,password,confirm,role,code){
    if(!name || !email || !password || !confirm) return 'Todos los campos son obligatorios.';
    if(role === 'medico' && !code) return 'Ingresa el código de médico.';
    if(password !== confirm) return 'Las contraseñas no coinciden.';
    if(password.length < 8) return 'La contraseña debe tener al menos 8 caracteres.';
    if(!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'La contraseña debe incluir letras y números.';
    // basic email regex
    if(!/^\S+@\S+\.\S+$/.test(email)) return 'Correo inválido.';
    return '';
  }

  async function doRegister(){
    showError('');
    clearFieldErrors();
    const name = ($('register-name') && $('register-name').value || '').trim();
    const email = ($('register-email') && $('register-email').value || '').trim();
    const password = ($('register-password') && $('register-password').value || '').trim();
    const confirm = ($('register-password-confirm') && $('register-password-confirm').value || '').trim();
    const role = selectedRole();
    const code = ($('register-code') && $('register-code').value || '').trim();

    // inline validation
    let ok = true;
    if(!name){ setFieldError('register-name','Nombre es obligatorio.'); ok = false; }
    if(!email){ setFieldError('register-email','Correo es obligatorio.'); ok = false; }
    if(!password){ setFieldError('register-password','Contraseña es obligatoria.'); ok = false; }
    if(!confirm){ setFieldError('register-password-confirm','Confirma la contraseña.'); ok = false; }
    if(role === 'medico' && !code){ setFieldError('register-code','Código de médico obligatorio.'); ok = false; }
    if(!ok) return;

    const v = validateRegister(name,email,password,confirm,role,code);
    if(v) return showError(v);

    try{
      const payload = { name, email, password, role };
      if(role === 'medico') payload.code = code;
      const res = await fetch('/api/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const data = await res.json();
      if(!res.ok) {
        if(data.detail === 'CODIGO_INVALIDO') return showError('El código de médico no es válido.');
        return showError(data.detail || 'No se pudo registrar.');
      }
      if(data.user?.token){ window.localStorage.setItem('avresolutions_token', data.user.token); }
      window.location.href = data.user?.role === 'medico' ? '/doctor.html' : '/';
    }catch(e){ showError('Error de red. Intenta de nuevo.'); }
  }

  // forgot password
  async function doForgot(){
    showError('');
    const email = ($('forgot-email') && $('forgot-email').value || '').trim();
    clearFieldErrors();
    if(!email){ setFieldError('forgot-email','Correo es obligatorio.'); return; }
    try{
      const res = await fetch('/api/forgot-password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email})});
      if(!res.ok){ const d = await res.json().catch(()=>({})); return showError(d.detail || 'No se pudo procesar la solicitud.'); }
      const success = document.getElementById('forgot-success');
      if(success) success.style.display = 'block';
    }catch(e){ showError('Error de red. Intenta de nuevo.'); }
  }

  if(loginSubmit) loginSubmit.addEventListener('click', doLogin);
  if(registerSubmit) registerSubmit.addEventListener('click', doRegister);
  if(forgotSubmit) forgotSubmit.addEventListener('click', doForgot);
  roleInputs.forEach(input => input.addEventListener('change', updateDoctorCodeVisibility));
  updateDoctorCodeVisibility();

  // Reset password page handling (token in query param)
  const resetSubmit = $('reset-submit');
  if (resetSubmit) {
    resetSubmit.addEventListener('click', async () => {
      showError('');
      clearFieldErrors();
      const pw = $('new-password')?.value.trim() || '';
      const confirm = $('new-password-confirm')?.value.trim() || '';
      if (!pw) { setFieldError('new-password', 'Ingresa una contraseña.'); return; }
      if (pw.length < 8) { setFieldError('new-password', 'La contraseña debe tener al menos 8 caracteres.'); return; }
      if (pw !== confirm) { setFieldError('new-password-confirm', 'Las contraseñas no coinciden.'); return; }

      const params = new URLSearchParams(window.location.search);
      const token = params.get('token');
      if (!token) return showError('Token inválido o ausente.');

      try {
        const res = await fetch('/api/reset-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password: pw }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return showError(data.detail || 'No se pudo restablecer la contraseña.');
        const success = document.getElementById('reset-success');
        if (success) {
          success.textContent = 'Contraseña restablecida correctamente. Ahora puedes iniciar sesión.';
          success.style.display = 'block';
        }
      } catch (e) {
        showError('Error de red. Intenta de nuevo.');
      }
    });
  }

  // allow pressing Enter to submit
  ['login-email','login-password','register-name','register-email','register-code','register-password','register-password-confirm','forgot-email']
    .forEach(id=>{ const el=$(id); if(!el) return; el.addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ const page = location.pathname.endsWith('register.html'); if(page){ if(registerSubmit) registerSubmit.click(); } else if(location.pathname.endsWith('forgot-password.html')){ if(forgotSubmit) forgotSubmit.click(); } else { if(loginSubmit) loginSubmit.click(); } } }); });
})();
