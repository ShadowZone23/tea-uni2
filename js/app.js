// 1. ALMACENAMIENTO DE SESIÓN INTELIGENTE Y CONEXIÓN A SUPABASE
const SUPABASE_URL = 'https://teqnqybmvikwsvegtcrh.supabase.co';
const SUPABASE_KEY = 'sb_publishable_aM2kk5D9_ARa2gZnHZELzQ_p89AyrNQ';

// Si "Mantener sesión iniciada" no está marcado, usa sessionStorage (se borra al cerrar el navegador)
const customAuthStorage = {
  getItem: (key) => localStorage.getItem(key) || sessionStorage.getItem(key),
  setItem: (key, value) => {
    if (localStorage.getItem('tea_remember_me') === 'true') {
      localStorage.setItem(key, value);
      sessionStorage.removeItem(key);
    } else {
      sessionStorage.setItem(key, value);
      localStorage.removeItem(key);
    }
  },
  removeItem: (key) => {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  }
};

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    storage: customAuthStorage,
    persistSession: true,
    autoRefreshToken: true
  }
});

// Control de cierre automático por inactividad (20 minutos)
const INACTIVITY_LIMIT_MS = 20 * 60 * 1000;
const WARNING_BEFORE_MS = 60 * 1000;
let inactivityWarnTimer = null;
let inactivityLogoutTimer = null;
let countdownInterval = null;
let isWarningModalOpen = false;

// Estado global de sesión y datos
let currentUser = null;
let currentProfile = null;
let currentView = 'bitacora';
let selectedPatient = null;
let activeTab = 'bitacora';

let agendaDisplayMode = 'calendar';
let agendaWeekStart = getMondayOfWeek(new Date());
let agendaProfFilter = '';

let patientsList = [];
let professionalsList = [];
let bitacoraList = [];
let agendaList = [];

const $ = (sel) => document.querySelector(sel);
function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function getInitials(name) {
  return (name || 'TU')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(n => n[0].toUpperCase())
    .join('');
}

function getSpecClass(spec) {
  const map = {
    'Fonoaudiología': 'fono',
    'Terapia ocupacional': 'to',
    'Psicología': 'psico'
  };
  return map[spec] || '';
}

function renderSpecBadges(list) {
  if (!list || !list.length) return '<span class="tag">Sin asignar</span>';
  return `<div class="spec-group">${list.map(s => `<span class="tag ${getSpecClass(s)}">${s}</span>`).join('')}</div>`;
}

function getAssignedProfNames(ids) {
  if (!ids || !ids.length) return 'Sin profesionales asignados';
  const names = ids
    .map(id => professionalsList.find(p => p.id === id))
    .filter(Boolean)
    .map(p => `${p.nombre} (${p.especialidad || 'Terapia'})`);
  return names.length ? names.join(' · ') : 'Sin profesionales asignados';
}

function toISODate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getMondayOfWeek(d) {
  const date = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  return date;
}

function addDays(d, days) {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

function timeToMinutes(hhmm) {
  if (!hhmm) return 600;
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function addMinutesToTime(hhmm, minsToAdd = 45) {
  const total = Math.min(timeToMinutes(hhmm) + minsToAdd, 20 * 60);
  const h = String(Math.floor(total / 60)).padStart(2, '0');
  const m = String(total % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function cleanChileanMobile(raw) {
  let digits = (raw || '').replace(/\D/g, '');
  if (digits.startsWith('569') && digits.length > 8) digits = digits.slice(3);
  else if (digits.startsWith('9') && digits.length === 9) digits = digits.slice(1);
  return digits.slice(0, 8);
}

function format8Digits(digits) {
  return digits.length > 4 ? `${digits.slice(0, 4)} ${digits.slice(4)}` : digits;
}

function calculateAgeText(isoDate) {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const birth = new Date(y, m - 1, d);
  const today = new Date();
  if (birth > today) return '';

  let years = today.getFullYear() - birth.getFullYear();
  let months = today.getMonth() - birth.getMonth();
  if (today.getDate() < birth.getDate()) months--;
  if (months < 0) {
    years--;
    months += 12;
  }

  if (years <= 0) return `${months} ${months === 1 ? 'mes' : 'meses'}`;
  if (months === 0) return `${years} ${years === 1 ? 'año' : 'años'}`;
  return `${years} ${years === 1 ? 'año' : 'años'} y ${months} ${months === 1 ? 'mes' : 'meses'}`;
}

function getWeekRangeLabel(dateStr) {
  const parts = dateStr.split('-').map(Number);
  const monday = getMondayOfWeek(new Date(parts[0], parts[1] - 1, parts[2]));
  const sunday = addDays(monday, 6);

  const monthFmt = new Intl.DateTimeFormat('es-CL', { month: 'short' });
  const m1 = monthFmt.format(monday);
  const m2 = monthFmt.format(sunday);
  const range = m1 === m2
    ? `${monday.getDate()} al ${sunday.getDate()} de ${m2} ${sunday.getFullYear()}`
    : `${monday.getDate()} ${m1} al ${sunday.getDate()} ${m2} ${sunday.getFullYear()}`;
  return `Semana del ${range}`;
}

function formatDateCL(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : dateStr;
}

function showToast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2800);
}

function animateStage() {
  const stage = $('#viewRoot');
  stage.classList.remove('view-stage');
  void stage.offsetWidth;
  stage.classList.add('view-stage');
}

// VENTANA DEDICADA DE CONFIRMACIÓN DE BORRADO
function openConfirmDeleteModal({ tag, title, description, confirmLabel, onConfirm }) {
  $('#modalTag').textContent = tag || 'CONFIRMAR ELIMINACIÓN';
  $('#modalTitle').textContent = title;

  const body = $('#modalBody');
  body.innerHTML = `
    <div class="confirm-delete-box">
      ${description}
    </div>
  `;

  const actions = el('div', 'modal-actions');
  const cancelBtn = createBtn('Cancelar', 'btn-outline', closeModal);
  const confirmBtn = createBtn(confirmLabel || '🗑 Sí, eliminar', 'btn-danger', async () => {
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Eliminando...';
    await onConfirm();
  });

  actions.append(cancelBtn, confirmBtn);
  body.append(actions);
  openModal();
}

// 2. MONITOR DE INACTIVIDAD Y SEÑALES DE CIERRE DE SESIÓN
function stopInactivityMonitor() {
  clearTimeout(inactivityWarnTimer);
  clearTimeout(inactivityLogoutTimer);
  clearInterval(countdownInterval);
  isWarningModalOpen = false;
}

function resetInactivityTimers() {
  if (!currentUser || isWarningModalOpen) return;

  clearTimeout(inactivityWarnTimer);
  clearTimeout(inactivityLogoutTimer);

  inactivityWarnTimer = setTimeout(() => {
    openInactivityWarningModal();
  }, INACTIVITY_LIMIT_MS - WARNING_BEFORE_MS);

  inactivityLogoutTimer = setTimeout(() => {
    performSignOut('inactivity');
  }, INACTIVITY_LIMIT_MS);
}

function startInactivityMonitor() {
  stopInactivityMonitor();
  ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart'].forEach(evt => {
    window.addEventListener(evt, resetInactivityTimers, { passive: true });
  });
  resetInactivityTimers();
}

function openInactivityWarningModal() {
  if (!currentUser) return;
  isWarningModalOpen = true;
  let secondsLeft = 60;

  $('#modalTag').textContent = 'SEGURIDAD DE SESIÓN';
  $('#modalTitle').textContent = '¿Sigues trabajando en el sistema?';

  const body = $('#modalBody');
  body.innerHTML = `
    <div class="timeout-box">
      <p style="margin:0;color:var(--ink-soft)">No hemos detectado actividad en los últimos 19 minutos. Para proteger los datos de los niños, cerraremos tu sesión en:</p>
      <div class="timeout-counter" id="timeoutCountdown">60s</div>
    </div>
  `;

  const actions = el('div', 'modal-actions');
  actions.style.justifyContent = 'center';
  actions.append(
    createBtn('Cerrar sesión ahora', 'btn-outline', () => performSignOut('manual')),
    createBtn('✓ Sí, seguir conectado', 'btn-save', () => {
      clearInterval(countdownInterval);
      isWarningModalOpen = false;
      closeModal();
      resetInactivityTimers();
      showToast('Sesión extendida.');
    })
  );
  body.append(actions);
  openModal();

  clearInterval(countdownInterval);
  countdownInterval = setInterval(() => {
    secondsLeft--;
    const counterEl = $('#timeoutCountdown');
    if (counterEl) counterEl.textContent = `${Math.max(secondsLeft, 0)}s`;
    if (secondsLeft <= 0) {
      clearInterval(countdownInterval);
    }
  }, 1000);
}

function showLoginNotice(message, type = 'info') {
  const box = $('#loginNotice');
  if (!message) {
    box.classList.add('hidden');
    return;
  }
  box.textContent = message;
  box.className = `login-notice ${type === 'warn' ? 'warn' : ''}`.trim();
}

async function performSignOut(reason = 'manual') {
  stopInactivityMonitor();
  closeModal();
  localStorage.removeItem('tea_remember_me');
  await sb.auth.signOut();

  if (reason === 'inactivity') {
    showLoginScreen('⏳ Tu sesión se cerró automáticamente tras 20 minutos sin actividad para proteger la información.', 'warn');
  } else {
    showLoginScreen('✓ Cerraste tu sesión correctamente. Tu perfil quedó protegido.', 'info');
  }
}

// 3. AUTENTICACIÓN Y CARGA DE PERFIL
async function checkSession() {
  const { data: { session } } = await sb.auth.getSession();
  if (session && session.user) {
    await loadUserSession(session.user);
  } else {
    showLoginScreen();
  }
}

function showLoginScreen(noticeMsg = '', noticeType = 'info') {
  stopInactivityMonitor();
  currentUser = null;
  currentProfile = null;
  $('#rememberMe').checked = false;
  showLoginNotice(noticeMsg, noticeType);
  $('#loginScreen').classList.remove('hidden');
  $('#appShell').classList.add('hidden');
}

async function loadUserSession(user) {
  currentUser = user;
  const { data: profile, error } = await sb
    .from('perfiles')
    .select('*')
    .eq('id', user.id)
    .single();

  if (error || !profile) {
    showToast('Error al cargar el perfil de usuario. Revisa la tabla perfiles.');
    return;
  }

  currentProfile = profile;
  const isSec = profile.rol === 'secretaria';
  const isPersistent = localStorage.getItem('tea_remember_me') === 'true';

  $('#userAvatar').textContent = getInitials(profile.nombre);
  $('#userName').textContent = profile.nombre;
  $('#userRoleLabel').textContent = isSec ? 'Secretaría y Recepción' : (profile.especialidad || 'Profesional');
  $('#topbarRoleBadge').textContent = isSec ? '🗂️ Secretaría' : `🩺 ${profile.especialidad || 'Profesional'}`;
  $('#sidebarRoleText').textContent = isPersistent
    ? 'Equipo recordado · Cierre automático tras 20 min sin uso.'
    : 'Sesión temporal · Se cerrará al salir del navegador o tras 20 min sin uso.';

  showLoginNotice('');
  $('#loginScreen').classList.add('hidden');
  $('#appShell').classList.remove('hidden');

  startInactivityMonitor();

  currentView = isSec ? 'expedientes' : 'bitacora';
  activeTab = isSec ? 'general' : 'bitacora';
  renderSidebarMenu();
  await refreshAllData();
}

async function refreshAllData() {
  const isSec = currentProfile.rol === 'secretaria';

  const { data: profsData } = await sb
    .from('perfiles')
    .select('id, nombre, especialidad')
    .eq('rol', 'profesional')
    .order('nombre', { ascending: true });
  professionalsList = profsData || [];

  let query = sb.from('ninos').select('*').order('creado_en', { ascending: false });

  // Si el usuario es un profesional, filtramos para que solo vea sus niños asignados
  if (currentProfile && currentProfile.rol === 'profesional') {
    query = query.contains('profesionales_asignados', [currentUser.id]);
  }

  const { data: ninosData } = await query;
  patientsList = ninosData || [];

  if (!isSec) {
    const { data: bitData } = await sb
      .from('bitacora_semanal')
      .select('*, ninos(nombre, codigo)')
      .order('fecha_atencion', { ascending: false })
      .order('creado_en', { ascending: false });
    bitacoraList = bitData || [];
  } else {
    bitacoraList = [];
  }

  const { data: agData } = await sb
    .from('agenda')
    .select('*, ninos(nombre, codigo)')
    .order('fecha', { ascending: true })
    .order('hora', { ascending: true });
  agendaList = agData || [];

  if (selectedPatient) {
    selectedPatient = patientsList.find(p => p.id === selectedPatient.id) || null;
  }

  renderCurrentView();
}

// 4. NAVEGACIÓN Y MENÚ
function renderSidebarMenu() {
  const nav = $('#mainNav');
  nav.replaceChildren();
  const isSec = currentProfile.rol === 'secretaria';

  const items = isSec
    ? [
        ['expedientes', '▤', 'Fichas de niños'],
        ['agenda', '▦', 'Agenda']
      ]
    : [
        ['bitacora', '✎', 'Mi Bitácora'],
        ['expedientes', '▤', 'Mis niños asignados'],
        ['agenda', '▦', 'Agenda']
      ];

  items.forEach(([view, icon, label]) => {
    const btn = el('button', `nav-link ${currentView === view ? 'active' : ''}`);
    btn.innerHTML = `<span class="nav-icon">${icon}</span><span>${label}</span>`;
    btn.addEventListener('click', () => navigate(view));
    nav.append(btn);
  });
}

function navigate(view, patient = null) {
  currentView = view;
  if (patient) {
    selectedPatient = patient;
    activeTab = currentProfile.rol === 'profesional' ? 'bitacora' : 'general';
  }
  renderSidebarMenu();
  $('#sidebar').classList.remove('open');
  renderCurrentView();
}

function renderCurrentView() {
  animateStage();
  if (currentView === 'bitacora') renderBitacoraHome();
  else if (currentView === 'expedientes') renderPatientsList();
  else if (currentView === 'ficha' && selectedPatient) renderPatientProfile();
  else if (currentView === 'agenda') renderAgenda();
}

// 5. VISTA PROFESIONAL: MI BITÁCORA SEMANAL
function renderBitacoraHome() {
  $('#crumbCurrent').textContent = 'Mi Bitácora';
  $('#pageTitle').textContent = `Hola, ${currentProfile.nombre.split(' ')[0]}`;
  $('#pageDescription').textContent = 'Registra qué trabajaste esta semana con los niños que tienes a cargo.';

  const root = $('#viewRoot');
  root.replaceChildren();

  const hero = el('div', 'hero-action-card');
  hero.innerHTML = `
    <div>
      <h2>📓 Libro Bitácora Semanal</h2>
      <p>Tienes <strong>${patientsList.length} ${patientsList.length === 1 ? 'niño asignado' : 'niños asignados'}</strong> bajo tu tutela. Elige uno para registrar su sesión.</p>
    </div>
  `;
  hero.append(createBtn('＋ Escribir en Bitácora', '', () => openBitacoraModal()));
  root.append(hero);

  const panel = el('section', 'panel');
  const head = el('div', 'panel-head');
  const titleBox = el('div');
  titleBox.append(
    el('div', 'panel-title', 'Mis registros recientes en bitácora'),
    el('div', 'panel-sub', 'Haz clic en el nombre de un niño para abrir su ficha completa.')
  );
  head.append(titleBox);
  panel.append(head);

  const myEntries = bitacoraList.filter(e => e.profesional_id === currentUser.id);

  if (!myEntries.length) {
    panel.append(el('div', 'empty-state', 'Aún no has escrito registros en tu bitácora. Presiona "Escribir en Bitácora" para crear el primero.'));
  } else {
    myEntries.forEach(entry => {
      panel.append(buildJournalCard(entry, true));
    });
  }

  root.append(panel);
}

function buildJournalCard(entry, showPatientLink = false) {
  const specCls = getSpecClass(entry.especialidad);
  const card = el('article', `journal-entry ${specCls}`);
  const patientName = entry.ninos ? entry.ninos.nombre : 'Niño registrado';

  const privacyBadge = entry.compartida
    ? '<span class="tag">🤝 Compartida con el equipo</span>'
    : '<span class="tag private">🔒 Nota privada</span>';

  card.innerHTML = `
    <div class="journal-top">
      <div>
        <span class="journal-week">📅 ${entry.semana_label}</span>
        ${showPatientLink ? `<div class="journal-patient" data-pid="${entry.nino_id}">👦 ${patientName}</div>` : ''}
      </div>
      <div class="spec-group">
        <span class="tag ${specCls}">${entry.especialidad}</span>
        ${privacyBadge}
      </div>
    </div>
    <p class="journal-text">${entry.contenido}</p>
    <div class="journal-footer">
      <span>Escrito por: <strong>${entry.profesional_nombre}</strong></span>
      <span>Atención del ${formatDateCL(entry.fecha_atencion)}</span>
    </div>
  `;

  if (showPatientLink) {
    const link = card.querySelector('.journal-patient');
    link.addEventListener('click', () => {
      const found = patientsList.find(p => p.id === entry.nino_id);
      if (found) navigate('ficha', found);
    });
  }

  // Botones separados para Editar o Eliminar el registro propio
  if (currentUser && entry.profesional_id === currentUser.id) {
    const actionsRow = el('div', 'journal-actions');

    const editBtn = createBtn('✎ Editar', 'btn-outline btn-xs', () => {
      openBitacoraModal(entry.nino_id, entry);
    });

    const delBtn = createBtn('🗑 Eliminar', 'btn-danger btn-xs', () => {
      openConfirmDeleteModal({
        tag: 'ELIMINAR REGISTRO DE BITÁCORA',
        title: '¿Eliminar esta nota de la bitácora?',
        description: `Se borrará permanentemente tu registro de la <strong>${entry.semana_label}</strong> correspondiente a <strong>${patientName}</strong>.<br><br>Esta acción no se puede deshacer.`,
        confirmLabel: '🗑 Sí, eliminar nota',
        onConfirm: async () => {
          const { error } = await sb
            .from('bitacora_semanal')
            .delete()
            .eq('id', entry.id);

          if (error) {
            closeModal();
            showToast('Error al eliminar registro: ' + error.message);
            return;
          }

          closeModal();
          showToast('Registro eliminado de la bitácora.');
          await refreshAllData();
        }
      });
    });

    actionsRow.append(editBtn, delBtn);
    card.append(actionsRow);
  }

  return card;
}

// 6. LISTA DE FICHAS DE NIÑOS
function renderPatientsList() {
  const isSec = currentProfile.rol === 'secretaria';
  $('#crumbCurrent').textContent = isSec ? 'Fichas de niños' : 'Mis niños asignados';
  $('#pageTitle').textContent = isSec ? 'Fichas de niños' : 'Mis niños asignados';
  $('#pageDescription').textContent = isSec
    ? 'Crea fichas, asigna los terapeutas responsables y mantén al día los datos de contacto.'
    : 'Aquí aparecen únicamente los niños que están bajo tu tutela terapéutica.';

  const root = $('#viewRoot');
  root.replaceChildren();

  const toolbar = el('div', 'toolbar');
  const searchWrap = el('div', 'search');
  const searchInput = el('input');
  searchInput.placeholder = 'Buscar por nombre del niño, código o apoderado...';
  searchWrap.append(searchInput);

  const filterSelect = el('select', 'filter-select');
  ['Todas las terapias', 'Fonoaudiología', 'Terapia ocupacional', 'Psicología'].forEach((opt, idx) => {
    const o = el('option', '', opt);
    o.value = idx === 0 ? '' : opt;
    filterSelect.append(o);
  });

  toolbar.append(searchWrap, filterSelect);
  if (isSec) {
    toolbar.append(createBtn('＋ Crear ficha de niño', '', openNewPatientWizard));
  }
  root.append(toolbar);

  const panel = el('section', 'panel');
  const tableWrap = el('div', 'table-wrap');
  const table = el('table', 'data-table');
  table.innerHTML = `
    <thead>
      <tr>
        <th>Niño / Niña</th>
        <th>Código</th>
        <th>Apoderado y Teléfono</th>
        <th>Terapias y Profesionales</th>
        <th>Estado</th>
      </tr>
    </thead>
  `;
  const tbody = el('tbody');

  function renderRows() {
    tbody.replaceChildren();
    const term = searchInput.value.toLowerCase().trim();
    const spec = filterSelect.value;

    const filtered = patientsList.filter(p => {
      const matchesText = p.nombre.toLowerCase().includes(term)
        || p.codigo.toLowerCase().includes(term)
        || (p.apoderado || '').toLowerCase().includes(term);
      const matchesSpec = !spec || (p.especialidades && p.especialidades.includes(spec));
      return matchesText && matchesSpec;
    });

    if (!filtered.length) {
      const tr = el('tr');
      const msg = isSec
        ? 'No hay fichas registradas aún.'
        : 'Aún no tienes niños asignados bajo tu tutela. Secretaría debe asignarte en sus fichas.';
      tr.innerHTML = `<td colspan="5" class="empty-state">${msg}</td>`;
      tbody.append(tr);
      return;
    }

    filtered.forEach(p => {
      const tr = el('tr');
      tr.innerHTML = `
        <td><strong>${p.nombre}</strong><br><small style="color:var(--muted)">${p.edad || ''}</small></td>
        <td>${p.codigo}</td>
        <td><strong>${p.apoderado}</strong><br><small style="color:var(--muted)">${p.telefono || ''}</small></td>
        <td>${renderSpecBadges(p.especialidades)}<small style="display:block;color:var(--muted);margin-top:4px">${getAssignedProfNames(p.profesionales_asignados)}</small></td>
        <td><span class="tag ${p.estado === 'En evaluación' ? 'gold' : ''}">${p.estado}</span></td>
      `;
      tr.addEventListener('click', () => navigate('ficha', p));
      tbody.append(tr);
    });
  }

  searchInput.addEventListener('input', renderRows);
  filterSelect.addEventListener('change', renderRows);
  renderRows();

  table.append(tbody);
  tableWrap.append(table);
  panel.append(tableWrap);
  root.append(panel);
}

// 7. FICHA INDIVIDUAL DEL NIÑO
function renderPatientProfile() {
  const p = selectedPatient;
  const isSec = currentProfile.rol === 'secretaria';

  $('#crumbCurrent').textContent = p.nombre;
  $('#pageTitle').textContent = 'Ficha del niño';
  $('#pageDescription').textContent = isSec
    ? 'Datos personales, familiares y profesionales asignados.'
    : 'Archivo semanal de terapias y datos de contacto.';

  const root = $('#viewRoot');
  root.replaceChildren();

  const banner = el('div', 'profile-banner');
  banner.append(el('div', 'person-avatar', getInitials(p.nombre)));
  const mainInfo = el('div', 'profile-main');
  mainInfo.append(
    el('h2', '', p.nombre),
    el('p', '', `${p.codigo} · ${p.edad || 'Edad no indicada'} · Apoderado: ${p.apoderado}`)
  );

  // Botones separados para evitar confusión entre Editar y Eliminar
  const actions = el('div', 'profile-actions');
  if (!isSec) {
    actions.append(createBtn('＋ Escribir en Bitácora', '', () => openBitacoraModal(p.id)));
  } else {
    actions.append(
      createBtn('✎ Editar datos', 'btn-outline', () => openEditPatientModal(p)),
      createBtn('🗑 Eliminar ficha', 'btn-danger', () => openDeletePatientModal(p))
    );
  }
  actions.append(createBtn('← Volver', 'btn-outline', () => navigate('expedientes')));
  banner.append(mainInfo, actions);
  root.append(banner);

  const panel = el('section', 'panel');
  const tabsBar = el('div', 'tabs');

  const tabs = isSec
    ? [['general', 'Datos del Niño y Familia']]
    : [
        ['bitacora', '📓 Bitácora Semanal (Archivo)'],
        ['general', 'Datos del Niño y Familia']
      ];

  tabs.forEach(([key, label]) => {
    const btn = el('button', `tab ${activeTab === key ? 'active' : ''}`, label);
    btn.addEventListener('click', () => {
      activeTab = key;
      renderPatientProfile();
    });
    tabsBar.append(btn);
  });

  panel.append(tabsBar);

  if (activeTab === 'bitacora' && !isSec) {
    const head = el('div', 'panel-head');
    const info = el('div');
    info.append(
      el('div', 'panel-title', `Archivo semanal de ${p.nombre}`),
      el('div', 'panel-sub', 'Registros semanales realizados por el equipo asignado.')
    );
    head.append(info);
    panel.append(head);

    const entries = bitacoraList.filter(e => e.nino_id === p.id);
    if (!entries.length) {
      panel.append(el('div', 'empty-state', 'Aún no hay registros semanales en la bitácora de este niño.'));
    } else {
      entries.forEach(entry => panel.append(buildJournalCard(entry, false)));
    }
  } else {
    const grid = el('div', 'detail-grid');
    const fields = [
      ['Nombre completo del niño/a', p.nombre],
      ['Código interno', p.codigo],
      ['Fecha de nacimiento', p.fecha_nacimiento || 'No registrada'],
      ['Edad', p.edad || 'No registrada'],
      ['Apoderado / Familiar responsable', p.apoderado],
      ['Teléfono de contacto', p.telefono || 'No registrado'],
      ['Correo electrónico', p.correo || 'No registrado'],
      ['Establecimiento educacional', p.establecimiento || 'No registrado'],
      ['Profesionales a cargo', getAssignedProfNames(p.profesionales_asignados)],
      ['Estado', p.estado]
    ];
    fields.forEach(([k, v]) => {
      const box = el('div', 'detail-field');
      box.append(el('small', '', k), el('strong', '', v));
      grid.append(box);
    });
    panel.append(grid);

    if (isSec) {
      const notice = el('div', 'privacy-banner');
      notice.textContent = '🔒 El Libro Bitácora de los profesionales está protegido y solo lo ven los terapeutas marcados en "Profesionales a cargo".';
      panel.append(notice);
    }
  }

  root.append(panel);
}

// 8. AGENDA SEMANAL TIPO GOOGLE CALENDAR + LISTA CRUD
function layoutDayEvents(events) {
  const items = events.map(ev => {
    const startMin = timeToMinutes(ev.hora);
    const endMin = ev.hora_fin ? Math.max(timeToMinutes(ev.hora_fin), startMin + 30) : startMin + 45;
    return { ev, startMin, endMin, col: 0, totalCols: 1 };
  }).sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);

  const clusters = [];
  let currentCluster = [];
  let clusterEnd = -1;

  items.forEach(item => {
    if (currentCluster.length && item.startMin >= clusterEnd) {
      clusters.push(currentCluster);
      currentCluster = [];
      clusterEnd = -1;
    }
    currentCluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.endMin);
  });
  if (currentCluster.length) clusters.push(currentCluster);

  clusters.forEach(cluster => {
    const colEnds = [];
    cluster.forEach(item => {
      let placedCol = colEnds.findIndex(end => end <= item.startMin);
      if (placedCol === -1) {
        placedCol = colEnds.length;
        colEnds.push(item.endMin);
      } else {
        colEnds[placedCol] = item.endMin;
      }
      item.col = placedCol;
    });
    const total = colEnds.length;
    cluster.forEach(item => { item.totalCols = total; });
  });

  return items;
}

function renderAgenda() {
  const isSec = currentProfile.rol === 'secretaria';
  $('#crumbCurrent').textContent = 'Agenda';
  $('#pageTitle').textContent = 'Agenda de atenciones';
  $('#pageDescription').textContent = isSec
    ? 'Haz clic en una sesión para editarla o eliminarla, o en un espacio libre para agendar.'
    : 'Visualiza los horarios semanales y las salas programadas.';

  const root = $('#viewRoot');
  root.replaceChildren();

  const panel = el('section', 'panel');

  const toolbar = el('div', 'cal-toolbar');
  const navLeft = el('div', 'cal-nav');

  const prevBtn = createBtn('‹', 'btn-outline btn-sm', () => {
    agendaWeekStart = addDays(agendaWeekStart, -7);
    renderAgenda();
  });
  const todayBtn = createBtn('Hoy', 'btn-outline btn-sm', () => {
    agendaWeekStart = getMondayOfWeek(new Date());
    renderAgenda();
  });
  const nextBtn = createBtn('›', 'btn-outline btn-sm', () => {
    agendaWeekStart = addDays(agendaWeekStart, 7);
    renderAgenda();
  });

  const sat = addDays(agendaWeekStart, 5);
  const monthFmt = new Intl.DateTimeFormat('es-CL', { month: 'long' });
  const mStart = monthFmt.format(agendaWeekStart);
  const mEnd = monthFmt.format(sat);
  const weekHeading = mStart === mEnd
    ? `${agendaWeekStart.getDate()} – ${sat.getDate()} de ${mEnd} ${sat.getFullYear()}`
    : `${agendaWeekStart.getDate()} ${mStart} – ${sat.getDate()} ${mEnd} ${sat.getFullYear()}`;

  navLeft.append(prevBtn, todayBtn, nextBtn, el('span', 'cal-week-title', weekHeading));

  const navRight = el('div', 'cal-controls-right');

  const profFilter = el('select', 'filter-select');
  profFilter.style.height = '38px';
  profFilter.innerHTML = `<option value="">Todos los profesionales</option>` +
    professionalsList.map(pr => `<option value="${pr.nombre}" ${agendaProfFilter === pr.nombre ? 'selected' : ''}>${pr.nombre}</option>`).join('');
  profFilter.addEventListener('change', () => {
    agendaProfFilter = profFilter.value;
    renderAgenda();
  });

  const toggleWrap = el('div', 'view-toggle');
  const btnCal = el('button', `toggle-btn ${agendaDisplayMode === 'calendar' ? 'active' : ''}`, '📅 Calendario');
  const btnList = el('button', `toggle-btn ${agendaDisplayMode === 'list' ? 'active' : ''}`, '☰ Lista');
  btnCal.addEventListener('click', () => { agendaDisplayMode = 'calendar'; renderAgenda(); });
  btnList.addEventListener('click', () => { agendaDisplayMode = 'list'; renderAgenda(); });
  toggleWrap.append(btnCal, btnList);

  navRight.append(profFilter, toggleWrap);
  if (isSec) {
    navRight.append(createBtn('＋ Agendar hora', 'btn-sm', () => openAgendaModal()));
  }

  toolbar.append(navLeft, navRight);
  panel.append(toolbar);

  const visibleAgenda = agendaList.filter(a => !agendaProfFilter || a.profesional_nombre === agendaProfFilter);

  if (agendaDisplayMode === 'calendar') {
    const START_HOUR = 8;
    const END_HOUR = 20;
    const HOUR_HEIGHT = 64;
    const dayNames = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB'];
    const todayISO = toISODate(new Date());

    const wrapper = el('div', 'cal-wrapper');
    const inner = el('div', 'cal-grid-inner');

    const headerRow = el('div', 'cal-days-header');
    headerRow.append(el('div', 'cal-corner'));

    const weekDays = [];
    for (let i = 0; i < 6; i++) {
      const d = addDays(agendaWeekStart, i);
      const iso = toISODate(d);
      weekDays.push({ date: d, iso, label: dayNames[i] });

      const dh = el('div', `cal-day-head ${iso === todayISO ? 'is-today' : ''}`);
      dh.innerHTML = `<span class="cal-day-name">${dayNames[i]}</span><span class="cal-day-num">${d.getDate()}</span>`;
      headerRow.append(dh);
    }
    inner.append(headerRow);

    const bodyGrid = el('div', 'cal-body');
    const timesCol = el('div', 'cal-times-col');
    for (let h = START_HOUR; h < END_HOUR; h++) {
      const lbl = el('div', 'cal-time-label', `${String(h).padStart(2, '0')}:00`);
      timesCol.append(lbl);
    }
    bodyGrid.append(timesCol);

    const now = new Date();
    const nowMinutes = now.getHours() * 60 + now.getMinutes();

    weekDays.forEach(wd => {
      const col = el('div', `cal-day-col ${wd.iso === todayISO ? 'is-today' : ''} ${isSec ? 'clickable' : ''}`);

      for (let h = START_HOUR; h < END_HOUR; h++) {
        const slot = el('div', 'cal-hour-slot');
        if (isSec) {
          slot.title = `Agendar el ${formatDateCL(wd.iso)} a las ${String(h).padStart(2, '0')}:00`;
          slot.addEventListener('click', () => {
            const startStr = `${String(h).padStart(2, '0')}:00`;
            openAgendaModal(null, { fecha: wd.iso, hora: startStr });
          });
        }
        col.append(slot);
      }

      if (wd.iso === todayISO && nowMinutes >= START_HOUR * 60 && nowMinutes <= END_HOUR * 60) {
        const nowLine = el('div', 'cal-now-line');
        nowLine.style.top = `${((nowMinutes - START_HOUR * 60) / 60) * HOUR_HEIGHT}px`;
        col.append(nowLine);
      }

      const dayEvents = visibleAgenda.filter(a => a.fecha === wd.iso);
      const laidOut = layoutDayEvents(dayEvents);

      laidOut.forEach(({ ev, startMin, endMin, col: colIdx, totalCols }) => {
        const clampedStart = Math.max(startMin, START_HOUR * 60);
        const clampedEnd = Math.min(endMin, END_HOUR * 60);
        if (clampedEnd <= clampedStart) return;

        const topPx = ((clampedStart - START_HOUR * 60) / 60) * HOUR_HEIGHT + 2;
        const heightPx = Math.max(((clampedEnd - clampedStart) / 60) * HOUR_HEIGHT - 4, 28);
        const widthPct = 100 / totalCols;
        const leftPct = colIdx * widthPct;

        const pName = ev.ninos ? ev.ninos.nombre : 'Niño';
        const endStr = ev.hora_fin || addMinutesToTime(ev.hora, 45);
        const card = el('div', `cal-event ${getSpecClass(ev.especialidad)}`);
        card.style.top = `${topPx}px`;
        card.style.height = `${heightPx}px`;
        card.style.width = `calc(${widthPct}% - 4px)`;
        card.style.left = `calc(${leftPct}% + 2px)`;

        card.innerHTML = `
          <strong>${pName}</strong>
          <span>${ev.hora}–${endStr} · Sala ${ev.sala}</span>
          <span>${ev.profesional_nombre}</span>
        `;

        card.addEventListener('click', (e) => {
          e.stopPropagation();
          if (isSec) {
            openAgendaModal(ev);
          } else {
            openSessionDetailModal(ev);
          }
        });

        col.append(card);
      });

      bodyGrid.append(col);
    });

    inner.append(bodyGrid);
    wrapper.append(inner);
    panel.append(wrapper);
  } else {
    const weekEndISO = toISODate(sat);
    const weekStartISO = toISODate(agendaWeekStart);
    const weekEvents = visibleAgenda.filter(a => a.fecha >= weekStartISO && a.fecha <= weekEndISO);

    const tableWrap = el('div', 'table-wrap');
    const table = el('table', 'data-table');
    table.innerHTML = `
      <thead>
        <tr>
          <th>Fecha y Horario</th>
          <th>Niño / Niña</th>
          <th>Terapia</th>
          <th>Sala</th>
          <th>Profesional</th>
          ${isSec ? '<th style="text-align:right">Acciones</th>' : ''}
        </tr>
      </thead>
    `;
    const tbody = el('tbody');

    if (!weekEvents.length) {
      tbody.innerHTML = `<tr><td colspan="${isSec ? 6 : 5}" class="empty-state">No hay horas agendadas en esta semana.</td></tr>`;
    } else {
      weekEvents.forEach(app => {
        const tr = el('tr');
        const pName = app.ninos ? app.ninos.nombre : 'Niño';
        const endStr = app.hora_fin || addMinutesToTime(app.hora, 45);

        tr.innerHTML = `
          <td><strong>${formatDateCL(app.fecha)}</strong><br><small style="color:var(--muted)">${app.hora} – ${endStr}</small></td>
          <td><strong>${pName}</strong></td>
          <td><span class="tag ${getSpecClass(app.especialidad)}">${app.especialidad}</span></td>
          <td>${app.sala}</td>
          <td>${app.profesional_nombre}</td>
          ${isSec ? '<td style="text-align:right"><button type="button" class="btn btn-outline btn-sm">✎ Editar</button></td>' : ''}
        `;

        tr.addEventListener('click', () => {
          if (isSec) openAgendaModal(app);
          else openSessionDetailModal(app);
        });
        tbody.append(tr);
      });
    }

    table.append(tbody);
    tableWrap.append(table);
    panel.append(tableWrap);
  }

  root.append(panel);
}

function openSessionDetailModal(app) {
  const pName = app.ninos ? app.ninos.nombre : 'Niño';
  const endStr = app.hora_fin || addMinutesToTime(app.hora, 45);

  $('#modalTag').textContent = app.especialidad.toUpperCase();
  $('#modalTitle').textContent = pName;

  const body = $('#modalBody');
  body.innerHTML = `
    <div class="detail-grid">
      <div class="detail-field"><small>Fecha</small><strong>${formatDateCL(app.fecha)}</strong></div>
      <div class="detail-field"><small>Horario</small><strong>${app.hora} – ${endStr}</strong></div>
      <div class="detail-field"><small>Sala</small><strong>${app.sala}</strong></div>
      <div class="detail-field"><small>Profesional</small><strong>${app.profesional_nombre}</strong></div>
    </div>
  `;

  const actions = el('div', 'modal-actions');
  actions.append(createBtn('Cerrar', 'btn-outline', closeModal));

  const found = patientsList.find(x => x.id === app.nino_id);
  if (found) {
    actions.append(createBtn('📓 Abrir ficha y bitácora', '', () => {
      closeModal();
      navigate('ficha', found);
    }));
  }

  body.append(actions);
  openModal();
}

// 9. MODALES CRUD DE AGENDA
function openAgendaModal(existingApp = null, defaults = {}) {
  if (!patientsList.length) {
    showToast('Primero crea una ficha de niño antes de agendar.');
    return;
  }

  const isEdit = Boolean(existingApp);
  const initDate = isEdit ? existingApp.fecha : (defaults.fecha || toISODate(new Date()));
  const initStart = isEdit ? existingApp.hora : (defaults.hora || '10:00');
  const initEnd = isEdit
    ? (existingApp.hora_fin || addMinutesToTime(existingApp.hora, 45))
    : addMinutesToTime(initStart, 45);

  $('#modalTag').textContent = isEdit ? 'EDITAR SESIÓN · AGENDA' : 'NUEVA SESIÓN · AGENDA';
  $('#modalTitle').textContent = isEdit ? 'Modificar hora agendada' : 'Agendar nueva hora';

  const profOptions = professionalsList.length
    ? professionalsList.map(pr => {
        const selected = isEdit && existingApp.profesional_nombre === pr.nombre ? 'selected' : '';
        return `<option value="${pr.nombre}" data-spec="${pr.especialidad || 'Terapia'}" ${selected}>${pr.nombre} (${pr.especialidad || 'Terapia'})</option>`;
      }).join('')
    : '<option value="Profesional asignado" data-spec="Fonoaudiología">Profesional asignado</option>';

  const body = $('#modalBody');
  body.innerHTML = `
    <div class="form-group">
      <label>Niño o niña *</label>
      <select class="field-input" id="aPatient">
        ${patientsList.map(p => `<option value="${p.id}" ${isEdit && existingApp.nino_id === p.id ? 'selected' : ''}>${p.nombre} (${p.codigo})</option>`).join('')}
      </select>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label>Fecha *</label>
        <input type="date" class="field-input" id="aDate" value="${initDate}">
      </div>
      <div class="form-group">
        <label>Sala *</label>
        <input type="text" class="field-input" id="aRoom" placeholder="Ej. Sala 1" value="${isEdit ? existingApp.sala : ''}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label>Hora inicio *</label>
        <input type="time" class="field-input" id="aTime" value="${initStart}">
      </div>
      <div class="form-group">
        <label>Hora término *</label>
        <input type="time" class="field-input" id="aEndTime" value="${initEnd}">
      </div>
    </div>
    <div class="form-group">
      <label>Profesional que atiende *</label>
      <select class="field-input" id="aProf">${profOptions}</select>
    </div>
    <div class="form-group" style="margin-top: 12px;">
      <label class="remember-row" for="aRepeat">
        <input type="checkbox" id="aRepeat">
        <span>🔄 Repetir esta misma hora todos los días martes (por los próximos 2 meses)</span>
      </label>
    </div>
  `;

  const startInput = $('#aTime');
  const endInput = $('#aEndTime');
  startInput.addEventListener('change', () => {
    if (startInput.value) {
      endInput.value = addMinutesToTime(startInput.value, 45);
    }
  });

  const actions = el('div', 'modal-actions');
  actions.style.justifyContent = isEdit ? 'space-between' : 'flex-end';

  if (isEdit) {
    const pName = existingApp.ninos ? existingApp.ninos.nombre : 'este niño';
    const delBtn = createBtn('🗑 Eliminar hora', 'btn-danger', () => {
      openConfirmDeleteModal({
        tag: 'ELIMINAR HORA DE AGENDA',
        title: '¿Eliminar esta sesión agendada?',
        description: `Se quitará de la agenda la atención de <strong>${pName}</strong> del día <strong>${formatDateCL(existingApp.fecha)}</strong> a las <strong>${existingApp.hora}</strong>.`,
        confirmLabel: '🗑 Sí, eliminar hora',
        onConfirm: async () => {
          const { error } = await sb.from('agenda').delete().eq('id', existingApp.id);
          if (error) {
            closeModal();
            showToast('Error al eliminar: ' + error.message);
            return;
          }
          closeModal();
          showToast('Sesión eliminada de la agenda.');
          await refreshAllData();
        }
      });
    });
    actions.append(delBtn);
  }

  const rightBtns = el('div', 'spec-group');
  const saveBtn = createBtn(isEdit ? '✓ Guardar cambios' : '✓ Agendar hora', 'btn-save', async () => {
    const profSelect = $('#aProf');
    const selectedOption = profSelect.options[profSelect.selectedIndex];
    
    // --- AQUÍ PEGAS EL BLOQUE NUEVO ---
    const repeatWeekly = $('#aRepeat') ? $('#aRepeat').checked : false;
    const startVal = startInput.value || '10:00';
    const endVal = endInput.value || addMinutesToTime(startVal, 45);

    if (timeToMinutes(endVal) <= timeToMinutes(startVal)) {
      showToast('La hora de término debe ser posterior a la de inicio.');
      return;
    }
    const patientId = $('#aPatient').value;
    const dateVal = $('#aDate').value || initDate;

    const { data: citasExistentes, error: errCheck } = await sb
      .from('agenda')
      .select('*')
      .eq('nino_id', patientId)
      .eq('fecha', dateVal)
      .eq('hora', startVal);

    if (citasExistentes && citasExistentes.length > 0) {
      showToast('⚠️ Este niño ya tiene una terapia agendada a esta misma hora.');
      saveBtn.disabled = false;
      saveBtn.textContent = isEdit ? '✓ Guardar cambios' : '✓ Agendar hora';
      return; // Detiene el proceso para que no se duplique
    }

    // Si está marcado para repetir semanalmente (estilo Google Calendar)
    if (repeatWeekly && !isEdit) {
      // Obtenemos la fecha seleccionada asegurando que no haya desfase horario
      const rawDateStr = $('#aDate').value || initDate;
      const [year, month, day] = rawDateStr.split('-').map(Number);
      
      saveBtn.disabled = true;
      saveBtn.textContent = 'Generando agenda recurrente...';

      // Creamos las citas para las próximas 8 semanas (2 meses) exactas
      for (let i = 0; i < 8; i++) {
        // Creamos la fecha sumando 7 días por cada semana (i)
        let citaDate = new Date(year, month - 1, day + (i * 7));

        const payloadRecurrente = {
          nino_id: $('#aPatient').value,
          fecha: toISODate(citaDate),
          hora: startVal,
          hora_fin: endVal,
          especialidad: selectedOption.dataset.spec || 'Terapia',
          sala: $('#aRoom').value.trim() || 'Sala 1',
          profesional_nombre: profSelect.value
        };

        await sb.from('agenda').insert(payloadRecurrente);
      }

      closeModal();
      showToast('¡Horas recurrentes agendadas con éxito por 2 meses!');
      await refreshAllData();
      return;
    }
    // ----------------------------------

    // Guardado normal (para una sola cita o edición)
    const payload = {
      nino_id: $('#aPatient').value,
      fecha: $('#aDate').value || initDate,
      hora: startVal,
      hora_fin: endVal,
      especialidad: selectedOption.dataset.spec || 'Terapia',
      sala: $('#aRoom').value.trim() || 'Sala 1',
      profesional_nombre: profSelect.value
    };

    saveBtn.disabled = true;
    saveBtn.textContent = 'Guardando...';

    const query = isEdit
      ? sb.from('agenda').update(payload).eq('id', existingApp.id)
      : sb.from('agenda').insert(payload);

    const { error } = await query;
    if (error) {
      showToast('Error al guardar: ' + error.message);
      saveBtn.disabled = false;
      saveBtn.textContent = isEdit ? '✓ Guardar cambios' : '✓ Agendar hora';
      return;
    }

    const parts = payload.fecha.split('-').map(Number);
    agendaWeekStart = getMondayOfWeek(new Date(parts[0], parts[1] - 1, parts[2]));

    closeModal();
    showToast(isEdit ? 'Sesión actualizada.' : 'Hora agendada correctamente.');
    await refreshAllData();
  });

  rightBtns.append(createBtn('Cancelar', 'btn-outline', closeModal), saveBtn);
  actions.append(rightBtns);
  body.append(actions);
  openModal();
}

// 10. MODALES DE BITÁCORA (Crear / Editar) Y FICHAS DE NIÑOS (Crear / Editar / Eliminar)
function renderProfessionalsChecklist(selectedIds = []) {
  if (!professionalsList.length) {
    return '<p class="field-hint">Aún no hay cuentas de profesionales creadas en el sistema.</p>';
  }
  return `
    <div class="check-pills" id="wProfs">
      ${professionalsList.map(prof => `
        <label class="pill-check">
          <input type="checkbox" value="${prof.id}" data-spec="${prof.especialidad || ''}" ${selectedIds.includes(prof.id) ? 'checked' : ''}>
          <span>${prof.nombre} <small style="color:var(--muted)">(${prof.especialidad || 'Terapia'})</small></span>
        </label>
      `).join('')}
    </div>
  `;
}

function openBitacoraModal(preselectedId = '', existingEntry = null) {
  if (!patientsList.length) {
    showToast('No tienes niños asignados bajo tu tutela todavía.');
    return;
  }

  const isEdit = Boolean(existingEntry);
  const specName = currentProfile.especialidad || 'Terapia';
  const initDate = isEdit ? existingEntry.fecha_atencion : toISODate(new Date());
  const initPatientId = isEdit ? existingEntry.nino_id : preselectedId;

  $('#modalTag').textContent = isEdit ? `EDITAR REGISTRO · ${specName.toUpperCase()}` : specName.toUpperCase();
  $('#modalTitle').textContent = isEdit ? 'Editar entrada en Bitácora' : 'Escribir en Bitácora Semanal';

  const body = $('#modalBody');
  body.innerHTML = `
    <div class="form-group">
      <label>1. ¿Con qué niño/a trabajaste? *</label>
      <select class="field-input" id="bPatient" ${isEdit ? 'disabled' : ''}>
        ${patientsList.map(p => `<option value="${p.id}" ${p.id === initPatientId ? 'selected' : ''}>${p.nombre} (${p.codigo})</option>`).join('')}
      </select>
    </div>

    <div class="form-group">
      <label>2. Fecha de la atención (se agrupa por semana) *</label>
      <input type="date" class="field-input" id="bDate" value="${initDate}">
      <div class="week-preview" id="weekPreview">📅 ${getWeekRangeLabel(initDate)}</div>
    </div>

    <div class="form-group">
      <label>3. ¿Qué hicieron y trabajaron esta semana en terapia? *</label>
      <textarea class="field-textarea" id="bText" placeholder="Escribe de forma clara las actividades realizadas y cómo respondió el niño...">${isEdit ? existingEntry.contenido : ''}</textarea>
    </div>

    <div class="form-group">
      <label>4. Privacidad de este registro</label>
      <select class="field-input" id="bShared">
        <option value="true" ${!isEdit || existingEntry.compartida ? 'selected' : ''}>🤝 Compartido (Otros terapeutas asignados al niño pueden leerlo)</option>
        <option value="false" ${isEdit && !existingEntry.compartida ? 'selected' : ''}>🔒 Privado (Solo visible para ${specName})</option>
      </select>
    </div>
  `;

  const dateInput = $('#bDate');
  dateInput.addEventListener('change', () => {
    if (dateInput.value) $('#weekPreview').textContent = `📅 ${getWeekRangeLabel(dateInput.value)}`;
  });

  const actions = el('div', 'modal-actions');
  const saveBtn = createBtn(isEdit ? '✓ Guardar cambios' : '✓ Guardar en Bitácora', 'btn-save', async () => {
    const ninoId = $('#bPatient').value;
    const contenido = $('#bText').value.trim();
    const fechaAtencion = $('#bDate').value || initDate;
    const compartida = $('#bShared').value === 'true';

    if (!contenido) {
      showToast('Escribe qué trabajaron esta semana antes de guardar.');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = 'Guardando...';

    const query = isEdit
      ? sb.from('bitacora_semanal').update({
          semana_label: getWeekRangeLabel(fechaAtencion),
          fecha_atencion: fechaAtencion,
          compartida,
          contenido
        }).eq('id', existingEntry.id)
      : sb.from('bitacora_semanal').insert({
          nino_id: ninoId,
          profesional_id: currentUser.id,
          profesional_nombre: currentProfile.nombre,
          especialidad: specName,
          semana_label: getWeekRangeLabel(fechaAtencion),
          fecha_atencion: fechaAtencion,
          compartida,
          contenido
        });

    const { error } = await query;

    if (error) {
      showToast('Error al guardar: ' + error.message);
      saveBtn.disabled = false;
      saveBtn.textContent = isEdit ? '✓ Guardar cambios' : '✓ Guardar en Bitácora';
      return;
    }

    closeModal();
    showToast(isEdit ? 'Registro de bitácora actualizado.' : 'Registro guardado en el libro bitácora.');
    await refreshAllData();
  });

  actions.append(createBtn('Cancelar', 'btn-outline', closeModal), saveBtn);
  body.append(actions);
  openModal();
}

function openNewPatientWizard() {
  let step = 1;
  const todayISO = toISODate(new Date());
  const draft = {
    nombre: '',
    fecha_nacimiento_iso: '',
    edad: '',
    establecimiento: '',
    apoderado: '',
    telefono_digits: '',
    correo: '',
    profesionales_asignados: []
  };

  function renderStep() {
    $('#modalTag').textContent = `PASO ${step} DE 2 · SECRETARÍA`;
    $('#modalTitle').textContent = step === 1 ? 'Datos del niño o niña' : 'Apoderado y profesionales a cargo';

    const body = $('#modalBody');
    body.replaceChildren();

    const stepBar = el('div', 'step-bar');
    stepBar.innerHTML = `<div class="step-dot active"></div><div class="step-dot ${step === 2 ? 'active' : ''}"></div>`;
    body.append(stepBar);

    if (step === 1) {
      body.insertAdjacentHTML('beforeend', `
        <div class="form-group">
          <label>Nombre completo del niño o niña *</label>
          <input type="text" class="field-input" id="wName" placeholder="Ej. Tomás Muñoz" value="${draft.nombre}">
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Fecha de nacimiento *</label>
            <input type="date" class="field-input" id="wBirth" max="${todayISO}" value="${draft.fecha_nacimiento_iso}">
          </div>
          <div class="form-group">
            <label>Edad (se calcula sola)</label>
            <input type="text" class="field-input" id="wAge" placeholder="Elige fecha de nac." value="${draft.edad}" readonly>
          </div>
        </div>
        <div class="form-group">
          <label>Establecimiento educacional</label>
          <input type="text" class="field-input" id="wSchool" placeholder="Colegio o jardín infantil" value="${draft.establecimiento}">
        </div>
      `);

      const birthInput = $('#wBirth');
      const ageInput = $('#wAge');
      birthInput.addEventListener('change', () => {
        ageInput.value = calculateAgeText(birthInput.value);
      });

      const actions = el('div', 'modal-actions');
      actions.append(
        createBtn('Cancelar', 'btn-outline', closeModal),
        createBtn('Siguiente paso →', '', () => {
          draft.nombre = $('#wName').value.trim();
          draft.fecha_nacimiento_iso = $('#wBirth').value;
          draft.edad = $('#wAge').value.trim();
          draft.establecimiento = $('#wSchool').value.trim();

          if (!draft.nombre) {
            showToast('Escribe el nombre del niño para continuar.');
            $('#wName').focus();
            return;
          }
          if (!draft.fecha_nacimiento_iso) {
            showToast('Selecciona la fecha de nacimiento del niño.');
            $('#wBirth').focus();
            return;
          }
          step = 2;
          renderStep();
        })
      );
      body.append(actions);
    } else {
      body.insertAdjacentHTML('beforeend', `
        <div class="form-group">
          <label>Nombre del apoderado y parentesco *</label>
          <input type="text" class="field-input" id="wGuardian" placeholder="Ej. María González (Mamá)" value="${draft.apoderado}">
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Teléfono móvil (8 dígitos) *</label>
            <div class="phone-group">
              <span class="phone-prefix">+56 9</span>
              <input type="tel" inputmode="numeric" maxlength="9" class="phone-input" id="wPhone" placeholder="1234 5678" value="${format8Digits(draft.telefono_digits)}">
            </div>
            <span class="field-hint ${draft.telefono_digits.length === 8 ? 'ok' : ''}" id="phoneHint">
              ${draft.telefono_digits.length === 8 ? '✓ Número completo' : 'Escribe los 8 números después del +56 9'}
            </span>
          </div>
          <div class="form-group">
            <label>Correo electrónico (opcional)</label>
            <input type="email" class="field-input" id="wEmail" placeholder="correo@ejemplo.cl" value="${draft.correo}">
          </div>
        </div>
        <div class="form-group">
          <label>Profesionales a cargo (solo ellos podrán ver esta ficha):</label>
          ${renderProfessionalsChecklist(draft.profesionales_asignados)}
        </div>
      `);

      const phoneInput = $('#wPhone');
      const phoneHint = $('#phoneHint');

      phoneInput.addEventListener('input', () => {
        const clean = cleanChileanMobile(phoneInput.value);
        draft.telefono_digits = clean;
        phoneInput.value = format8Digits(clean);

        if (clean.length === 8) {
          phoneHint.textContent = '✓ Número completo';
          phoneHint.classList.add('ok');
        } else {
          phoneHint.textContent = `Faltan ${8 - clean.length} dígitos`;
          phoneHint.classList.remove('ok');
        }
      });

      const actions = el('div', 'modal-actions');
      const saveBtn = createBtn('✓ Guardar ficha', 'btn-save', async () => {
        draft.apoderado = $('#wGuardian').value.trim();
        draft.correo = $('#wEmail').value.trim();
        const checkedInputs = Array.from(document.querySelectorAll('#wProfs input:checked'));
        const assignedIds = checkedInputs.map(i => i.value);
        const autoSpecs = [...new Set(checkedInputs.map(i => i.dataset.spec).filter(Boolean))];

        if (!draft.apoderado) {
          showToast('Ingresa el nombre del apoderado.');
          $('#wGuardian').focus();
          return;
        }
        if (draft.telefono_digits.length !== 8) {
          showToast('Completa los 8 números del teléfono de contacto.');
          phoneInput.focus();
          return;
        }
        if (draft.correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.correo)) {
          showToast('El correo electrónico no tiene un formato válido.');
          $('#wEmail').focus();
          return;
        }

        saveBtn.disabled = true;
        saveBtn.textContent = 'Guardando...';

        const telefonoFinal = `+56 9 ${format8Digits(draft.telefono_digits)}`;

        const { data, error } = await sb
          .from('ninos')
          .insert({
            nombre: draft.nombre,
            fecha_nacimiento: formatDateCL(draft.fecha_nacimiento_iso),
            edad: draft.edad,
            establecimiento: draft.establecimiento || 'No informado',
            apoderado: draft.apoderado,
            telefono: telefonoFinal,
            correo: draft.correo || 'No informado',
            especialidades: autoSpecs,
            profesionales_asignados: assignedIds
          })
          .select()
          .single();

        if (error) {
          showToast('Error al crear ficha: ' + error.message);
          saveBtn.disabled = false;
          saveBtn.textContent = '✓ Guardar ficha';
          return;
        }

        closeModal();
        showToast('Ficha guardada y asignada correctamente.');
        await refreshAllData();
        if (data) navigate('ficha', data);
      });

      actions.append(createBtn('← Atrás', 'btn-outline', () => { step = 1; renderStep(); }), saveBtn);
      body.append(actions);
    }
  }

  openModal();
  renderStep();
}

function openEditPatientModal(p) {
  let digits = cleanChileanMobile(p.telefono);
  $('#modalTag').textContent = `EDITAR FICHA · ${p.codigo}`;
  $('#modalTitle').textContent = 'Actualizar datos de la ficha';

  const body = $('#modalBody');
  body.innerHTML = `
    <div class="form-group">
      <label>Nombre completo del niño o niña *</label>
      <input type="text" class="field-input" id="eName" value="${p.nombre}">
    </div>
    <div class="form-row">
      <div class="form-group">
        <label>Apoderado responsable *</label>
        <input type="text" class="field-input" id="eGuardian" value="${p.apoderado}">
      </div>
      <div class="form-group">
        <label>Teléfono móvil (8 dígitos) *</label>
        <div class="phone-group">
          <span class="phone-prefix">+56 9</span>
          <input type="tel" inputmode="numeric" maxlength="9" class="phone-input" id="ePhone" value="${format8Digits(digits)}">
        </div>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label>Establecimiento</label>
        <input type="text" class="field-input" id="eSchool" value="${p.establecimiento || ''}">
      </div>
      <div class="form-group">
        <label>Estado</label>
        <select class="field-input" id="eStatus">
          <option value="En atención" ${p.estado === 'En atención' ? 'selected' : ''}>En atención</option>
          <option value="En evaluación" ${p.estado === 'En evaluación' ? 'selected' : ''}>En evaluación</option>
          <option value="Alta / Egreso" ${p.estado === 'Alta / Egreso' ? 'selected' : ''}>Alta / Egreso</option>
        </select>
      </div>
    </div>
    <div class="form-group">
      <label>Profesionales a cargo de este niño:</label>
      ${renderProfessionalsChecklist(p.profesionales_asignados || [])}
    </div>
  `;

  const phoneInput = $('#ePhone');
  phoneInput.addEventListener('input', () => {
    digits = cleanChileanMobile(phoneInput.value);
    phoneInput.value = format8Digits(digits);
  });

  const actions = el('div', 'modal-actions');
  const saveBtn = createBtn('✓ Guardar cambios', 'btn-save', async () => {
    const nombre = $('#eName').value.trim();
    const apoderado = $('#eGuardian').value.trim();
    if (!nombre || !apoderado) {
      showToast('El nombre del niño y del apoderado son obligatorios.');
      return;
    }
    if (digits.length !== 8) {
      showToast('El teléfono debe tener 8 dígitos después del +56 9.');
      return;
    }

    const checkedInputs = Array.from(document.querySelectorAll('#wProfs input:checked'));
    const assignedIds = checkedInputs.map(i => i.value);
    const autoSpecs = [...new Set(checkedInputs.map(i => i.dataset.spec).filter(Boolean))];

    saveBtn.disabled = true;
    saveBtn.textContent = 'Guardando...';

    const { error } = await sb
      .from('ninos')
      .update({
        nombre,
        apoderado,
        telefono: `+56 9 ${format8Digits(digits)}`,
        establecimiento: $('#eSchool').value.trim() || 'No informado',
        estado: $('#eStatus').value,
        especialidades: autoSpecs,
        profesionales_asignados: assignedIds
      })
      .eq('id', p.id);

    if (error) {
      showToast('Error al actualizar: ' + error.message);
      saveBtn.disabled = false;
      saveBtn.textContent = '✓ Guardar cambios';
      return;
    }

    closeModal();
    showToast('Ficha actualizada correctamente.');
    await refreshAllData();
  });

  actions.append(createBtn('Cancelar', 'btn-outline', closeModal), saveBtn);
  body.append(actions);
  openModal();
}

function openDeletePatientModal(p) {
  openConfirmDeleteModal({
    tag: `ELIMINAR FICHA · ${p.codigo}`,
    title: `¿Eliminar la ficha de ${p.nombre}?`,
    description: `Esta acción eliminará permanentemente a <strong>${p.nombre}</strong> (${p.codigo}), junto con sus horas agendadas y sus registros de bitácora.<br><br>Si solo terminó su proceso pero deseas conservar su historial, puedes usar <em>Editar datos → Estado: Alta / Egreso</em>.`,
    confirmLabel: '🗑 Sí, eliminar ficha',
    onConfirm: async () => {
      const { error } = await sb
        .from('ninos')
        .delete()
        .eq('id', p.id);

      if (error) {
        closeModal();
        showToast('Error al eliminar ficha: ' + error.message);
        return;
      }

      selectedPatient = null;
      closeModal();
      showToast(`Ficha de ${p.nombre} eliminada.`);
      await refreshAllData();
      navigate('expedientes');
    }
  });
}

function createBtn(text, cls, fn) {
  const b = el('button', `btn ${cls}`.trim(), text);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
}

function openModal() {
  $('#modalBackdrop').classList.add('open');
  $('#modalBackdrop').setAttribute('aria-hidden', 'false');
}

function closeModal() {
  $('#modalBackdrop').classList.remove('open');
  $('#modalBackdrop').setAttribute('aria-hidden', 'true');
}

// EVENTOS GLOBALES
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('#loginEmail').value.trim();
  const password = $('#loginPassword').value;
  const remember = $('#rememberMe').checked;
  const btn = $('#loginSubmit');

  btn.disabled = true;
  btn.textContent = 'Ingresando...';

  if (remember) {
    localStorage.setItem('tea_remember_me', 'true');
  } else {
    localStorage.removeItem('tea_remember_me');
  }

  const { data, error } = await sb.auth.signInWithPassword({ email, password });

  btn.disabled = false;
  btn.textContent = 'Entrar al sistema';

  if (error) {
    localStorage.removeItem('tea_remember_me');
    showLoginNotice('Correo o contraseña incorrectos. Inténtalo nuevamente.', 'warn');
    return;
  }

  if (data.user) {
    await loadUserSession(data.user);
  }
});

$('#logoutBtn').addEventListener('click', () => performSignOut('manual'));

$('#brandHome').addEventListener('click', (e) => {
  e.preventDefault();
  if (currentProfile) {
    navigate(currentProfile.rol === 'profesional' ? 'bitacora' : 'expedientes');
  }
});
$('#mobileMenu').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
$('#modalClose').addEventListener('click', () => {
  if (!isWarningModalOpen) closeModal();
});
$('#modalBackdrop').addEventListener('click', (e) => {
  if (e.target === $('#modalBackdrop') && !isWarningModalOpen) closeModal();
});
$('#todayLabel').textContent = new Intl.DateTimeFormat('es-CL', { dateStyle: 'long' }).format(new Date());

// Arrancar verificando sesión activa
checkSession();
