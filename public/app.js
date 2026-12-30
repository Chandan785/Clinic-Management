(() => {
  'use strict';

  const TOKEN_KEY = 'clinic_api_token';

  const state = {
    token: localStorage.getItem(TOKEN_KEY) || '',
    user: null,
    activeTab: 'appointments',
    appointmentFilter: '',
    appointmentPage: 1,
    doctorSearch: '',
    doctorPage: 1,
  };

  // ---------- DOM Helpers ----------
  const $ = (id) => document.getElementById(id);

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'className') {
        node.className = value;
      } else if (key === 'textContent') {
        node.textContent = value;
      } else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else {
        node.setAttribute(key, value === true ? '' : String(value));
      }
    }
    const list = Array.isArray(children) ? children : [children];
    for (const child of list) {
      if (child === undefined || child === null || child === false) continue;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return node;
  }

  function setError(targetEl, message) {
    if (!targetEl) return;
    if (!message) {
      targetEl.textContent = '';
      targetEl.hidden = true;
    } else {
      targetEl.textContent = message;
      targetEl.hidden = false;
    }
  }

  function showToast(message, type = 'info') {
    const container = $('toast-container');
    const toast = el('div', {
      className: `toast ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`,
      textContent: message,
    });
    container.appendChild(toast);
    window.setTimeout(() => {
      toast.remove();
    }, 4200);
  }

  function formatDateTime(value) {
    if (!value) return '—';
    const normalized =
      typeof value === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
        ? `${value.replace(' ', 'T')}Z`
        : value;
    const d = new Date(normalized);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatFileSize(bytes) {
    if (!Number.isFinite(bytes)) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatErrorMessage(payload, fallback = 'Request failed.') {
    const err = payload && payload.error;
    if (!err) return fallback;
    if (Array.isArray(err.details) && err.details.length > 0) {
      return `${err.message} ${err.details.map((d) => d.message).join(' ')}`;
    }
    return err.message || fallback;
  }

  function formatNotificationSuffix(notification) {
    if (!notification || notification.reason === 'NOT_APPLICABLE') return '';
    if (notification.sent) return ' Email notification sent.';
    if (notification.skipped) {
      return notification.reason === 'EMAIL_DISABLED'
        ? ' (Email skipped: EMAIL_ENABLED=false.)'
        : ` (Email skipped: ${notification.reason}.)`;
    }
    if (notification.error) {
      return ` (Email failed, but change was saved: ${notification.error})`;
    }
    return '';
  }

  function statusBadgeClass(status) {
    const map = {
      REQUESTED: 'badge-requested',
      ACCEPTED: 'badge-accepted',
      COMPLETED: 'badge-completed',
      REJECTED: 'badge-rejected',
    };
    return `badge ${map[status] || ''}`;
  }

  function defaultFutureDateTimeLocal() {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    d.setMinutes(0, 0, 0);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // ---------- API Client ----------
  async function apiFetch(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (state.token) {
      headers.set('Authorization', `Bearer ${state.token}`);
    }
    let body = options.body;
    if (body && !(body instanceof FormData) && typeof body === 'object') {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(body);
    }

    const res = await fetch(path, {
      ...options,
      headers,
      body,
    });

    if (options.raw) {
      if (!res.ok) {
        let payload = null;
        try {
          payload = await res.json();
        } catch {
          // ignore non-JSON error
        }
        const error = new Error(formatErrorMessage(payload, `HTTP ${res.status}`));
        error.status = res.status;
        throw error;
      }
      return res;
    }

    let payload = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }

    if (!res.ok) {
      if (res.status === 401 && state.token && path !== '/api/auth/login') {
        clearSession();
        showAuthView();
      }
      const error = new Error(formatErrorMessage(payload, `HTTP ${res.status}`));
      error.status = res.status;
      error.payload = payload;
      throw error;
    }

    return payload;
  }

  async function downloadAuthorizedReport(report) {
    try {
      const res = await apiFetch(`/api/reports/${report.id}/download`, { raw: true });
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = el('a', { href: url, download: report.originalName || `report-${report.id}` });
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // ---------- Health Check ----------
  async function checkHealth() {
    const pills = [$('auth-health-pill'), $('app-health-pill')];
    try {
      const res = await fetch('/health');
      if (res.ok) {
        for (const p of pills) {
          p.textContent = 'API Online';
          p.className = 'health-pill health-ok';
        }
        return;
      }
    } catch {
      // fall through
    }
    for (const p of pills) {
      p.textContent = 'API Offline';
      p.className = 'health-pill health-down';
    }
  }

  // ---------- Session & Views ----------
  function saveSession(user, token) {
    state.user = user;
    state.token = token;
    localStorage.setItem(TOKEN_KEY, token);
  }

  function clearSession() {
    state.user = null;
    state.token = '';
    state.appointmentFilter = '';
    state.appointmentPage = 1;
    state.doctorSearch = '';
    state.doctorPage = 1;
    localStorage.removeItem(TOKEN_KEY);
  }

  function showAuthView() {
    $('auth-view').hidden = false;
    $('app-view').hidden = true;
    closeModal();
  }

  function showAppView() {
    $('auth-view').hidden = true;
    $('app-view').hidden = false;

    const u = state.user;
    $('user-name').textContent = u.name;
    $('user-role-badge').textContent =
      u.role === 'DOCTOR' && u.specialization ? `${u.role} · ${u.specialization}` : u.role;

    const tabs =
      u.role === 'PATIENT'
        ? [
            { id: 'doctors', label: 'Find Doctors' },
            { id: 'appointments', label: 'Appointments' },
            { id: 'reports', label: 'Medical Reports' },
            { id: 'profile', label: 'Health Profile' },
          ]
        : [
            { id: 'appointments', label: 'Appointments' },
            { id: 'doctors', label: 'Doctors Directory' },
          ];

    $('appointments-subtitle').textContent =
      u.role === 'PATIENT'
        ? 'Track appointment requests and read doctor notes.'
        : 'Review requests, inspect authorized patient records, write notes, and complete visits.';

    $('doctors-subtitle').textContent =
      u.role === 'PATIENT'
        ? 'Search doctors by specialization and request an appointment.'
        : 'Browse the clinic doctor directory by specialization.';

    const nav = $('nav-tabs-list');
    nav.innerHTML = '';
    for (const tab of tabs) {
      const btn = el('button', {
        type: 'button',
        className: 'nav-tab',
        'data-tab': tab.id,
        textContent: tab.label,
        onClick: () => switchTab(tab.id),
      });
      nav.appendChild(btn);
    }

    const defaultTab = tabs.some((t) => t.id === state.activeTab) ? state.activeTab : tabs[0].id;
    switchTab(defaultTab);
  }

  function switchTab(tabId) {
    state.activeTab = tabId;
    for (const btn of document.querySelectorAll('.nav-tab')) {
      btn.classList.toggle('active', btn.dataset.tab === tabId);
    }
    for (const panelId of ['appointments', 'doctors', 'reports', 'profile']) {
      $(`panel-${panelId}`).hidden = panelId !== tabId;
    }

    if (tabId === 'appointments') loadAppointments();
    if (tabId === 'doctors') loadDoctors();
    if (tabId === 'reports') loadReports();
    if (tabId === 'profile') loadProfile();
  }

  // ---------- Modal ----------
  function openModal(title, bodyNode) {
    $('modal-title').textContent = title;
    const body = $('modal-body');
    body.innerHTML = '';
    body.appendChild(bodyNode);
    $('modal-overlay').hidden = false;
  }

  function closeModal() {
    $('modal-overlay').hidden = true;
    $('modal-body').innerHTML = '';
  }

  // ---------- Pagination Renderer ----------
  function renderPagination(container, pagination, onPage) {
    container.innerHTML = '';
    if (!pagination || pagination.totalPages <= 1) {
      container.hidden = true;
      return;
    }
    container.hidden = false;
    const info = el('span', {
      textContent: `Page ${pagination.page} of ${pagination.totalPages} (${pagination.total} total)`,
    });
    const prevBtn = el('button', {
      type: 'button',
      className: 'btn btn-outline btn-sm',
      textContent: 'Previous',
      disabled: pagination.page <= 1,
      onClick: () => onPage(pagination.page - 1),
    });
    const nextBtn = el('button', {
      type: 'button',
      className: 'btn btn-outline btn-sm',
      textContent: 'Next',
      disabled: pagination.page >= pagination.totalPages,
      onClick: () => onPage(pagination.page + 1),
    });
    container.appendChild(info);
    container.appendChild(el('div', { className: 'pagination-controls' }, [prevBtn, nextBtn]));
  }

  // ---------- Auth Handlers ----------
  function switchAuthTab(tab) {
    const isLogin = tab === 'login';
    for (const btn of document.querySelectorAll('[data-auth-tab]')) {
      const active = btn.dataset.authTab === tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    }
    $('login-form').hidden = !isLogin;
    $('register-form').hidden = isLogin;
    setError($('login-error'), '');
    setError($('register-error'), '');
  }

  async function handleLogin(event) {
    event.preventDefault();
    const errorEl = $('login-error');
    const submitBtn = $('login-submit');
    setError(errorEl, '');
    submitBtn.disabled = true;

    try {
      const payload = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: {
          email: $('login-email').value.trim(),
          password: $('login-password').value,
        },
      });
      saveSession(payload.user, payload.token);
      $('login-form').reset();
      showAppView();
      showToast(`Welcome back, ${payload.user.name}.`, 'success');
    } catch (err) {
      setError(errorEl, err.message);
    } finally {
      submitBtn.disabled = false;
    }
  }

  async function handleRegister(event) {
    event.preventDefault();
    const errorEl = $('register-error');
    const submitBtn = $('register-submit');
    setError(errorEl, '');
    submitBtn.disabled = true;

    const role = $('reg-role').value;
    const body = {
      name: $('reg-name').value.trim(),
      email: $('reg-email').value.trim(),
      password: $('reg-password').value,
      role,
    };
    if (role === 'DOCTOR') {
      body.specialization = $('reg-specialization').value.trim();
    }

    try {
      const payload = await apiFetch('/api/auth/register', {
        method: 'POST',
        body,
      });
      saveSession(payload.user, payload.token);
      $('register-form').reset();
      $('reg-spec-field').hidden = true;
      $('reg-specialization').required = false;
      showAppView();
      showToast('Account created successfully.', 'success');
    } catch (err) {
      setError(errorEl, err.message);
    } finally {
      submitBtn.disabled = false;
    }
  }

  // ---------- Doctors ----------
  async function loadDoctors() {
    const listEl = $('doctors-list');
    const pagEl = $('doctors-pagination');
    listEl.innerHTML = '';
    listEl.appendChild(el('div', { className: 'empty-state', textContent: 'Loading doctors…' }));

    try {
      const params = new URLSearchParams({ page: String(state.doctorPage), limit: '12' });
      if (state.doctorSearch) {
        params.set('specialization', state.doctorSearch);
      }
      const res = await apiFetch(`/api/doctors?${params.toString()}`);
      listEl.innerHTML = '';

      if (!res.data.length) {
        listEl.appendChild(
          el('div', {
            className: 'empty-state',
            textContent: state.doctorSearch
              ? `No doctors found matching "${state.doctorSearch}".`
              : 'No doctors registered yet.',
          })
        );
        pagEl.hidden = true;
        return;
      }

      for (const doctor of res.data) {
        const card = el('article', { className: 'card doctor-card' }, [
          el('div', {}, [
            el('h3', { className: 'item-title', textContent: doctor.name }),
            el('span', { className: 'doctor-spec', textContent: doctor.specialization }),
          ]),
          state.user.role === 'PATIENT'
            ? el('button', {
                type: 'button',
                className: 'btn btn-primary btn-sm',
                textContent: 'Book Appointment',
                onClick: () => openBookingModal(doctor),
              })
            : null,
        ]);
        listEl.appendChild(card);
      }

      renderPagination(pagEl, res.pagination, (page) => {
        state.doctorPage = page;
        loadDoctors();
      });
    } catch (err) {
      listEl.innerHTML = '';
      listEl.appendChild(el('div', { className: 'empty-state', textContent: err.message }));
      pagEl.hidden = true;
    }
  }

  function openBookingModal(doctor) {
    const dateInput = el('input', {
      id: 'book-date',
      type: 'datetime-local',
      required: true,
      value: defaultFutureDateTimeLocal(),
    });
    const reasonInput = el('textarea', {
      id: 'book-reason',
      rows: 3,
      required: true,
      minlength: 3,
      maxlength: 1000,
      placeholder: 'Briefly describe the reason for your visit',
    });
    const errorEl = el('p', { className: 'form-error', hidden: true });
    const submitBtn = el('button', {
      type: 'submit',
      className: 'btn btn-primary',
      textContent: 'Request Appointment',
    });

    const form = el(
      'form',
      {
        className: 'form-stack',
        onSubmit: async (event) => {
          event.preventDefault();
          setError(errorEl, '');
          const parsedDate = new Date(dateInput.value);
          if (Number.isNaN(parsedDate.getTime())) {
            setError(errorEl, 'Please pick a valid date and time.');
            return;
          }
          submitBtn.disabled = true;
          try {
            const payload = await apiFetch('/api/appointments', {
              method: 'POST',
              body: {
                doctorId: doctor.id,
                appointmentDate: parsedDate.toISOString(),
                reason: reasonInput.value.trim(),
              },
            });
            closeModal();
            showToast(
              `Appointment requested with ${doctor.name}.${formatNotificationSuffix(payload.notification)}`,
              'success'
            );
            switchTab('appointments');
          } catch (err) {
            setError(errorEl, err.message);
          } finally {
            submitBtn.disabled = false;
          }
        },
      },
      [
        el('div', { className: 'detail-grid' }, [
          el('div', {}, [
            el('div', { className: 'detail-label', textContent: 'Doctor' }),
            el('div', { className: 'detail-value', textContent: doctor.name }),
          ]),
          el('div', {}, [
            el('div', { className: 'detail-label', textContent: 'Specialization' }),
            el('div', { className: 'detail-value', textContent: doctor.specialization }),
          ]),
        ]),
        el('div', { className: 'field' }, [
          el('label', { for: 'book-date', textContent: 'Preferred Date & Time' }),
          dateInput,
        ]),
        el('div', { className: 'field' }, [
          el('label', { for: 'book-reason', textContent: 'Reason for Visit' }),
          reasonInput,
        ]),
        errorEl,
        el('div', { className: 'form-footer' }, [
          el('button', {
            type: 'button',
            className: 'btn btn-outline',
            textContent: 'Cancel',
            onClick: closeModal,
          }),
          submitBtn,
        ]),
      ]
    );

    openModal('Request Appointment', form);
  }

  // ---------- Appointments ----------
  async function loadAppointments() {
    const listEl = $('appointments-list');
    const pagEl = $('appointments-pagination');
    listEl.innerHTML = '';
    listEl.appendChild(el('div', { className: 'empty-state', textContent: 'Loading appointments…' }));

    try {
      const params = new URLSearchParams({ page: String(state.appointmentPage), limit: '15' });
      if (state.appointmentFilter) {
        params.set('status', state.appointmentFilter);
      }
      const res = await apiFetch(`/api/appointments?${params.toString()}`);
      listEl.innerHTML = '';

      if (!res.data.length) {
        listEl.appendChild(
          el('div', {
            className: 'empty-state',
            textContent: state.appointmentFilter
              ? `No ${state.appointmentFilter.toLowerCase()} appointments.`
              : state.user.role === 'PATIENT'
              ? 'You have no appointments yet. Visit "Find Doctors" to book one.'
              : 'No appointment requests yet.',
          })
        );
        pagEl.hidden = true;
        return;
      }

      for (const appt of res.data) {
        const isDoctor = state.user.role === 'DOCTOR';
        const heading = isDoctor
          ? appt.patientName
          : `${appt.doctorName}${appt.doctorSpecialization ? ` · ${appt.doctorSpecialization}` : ''}`;

        const actions = [];

        if (isDoctor && appt.status === 'REQUESTED') {
          actions.push(
            el('button', {
              type: 'button',
              className: 'btn btn-success btn-sm',
              textContent: 'Accept',
              onClick: () => updateAppointmentStatus(appt.id, 'ACCEPTED'),
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-danger btn-sm',
              textContent: 'Reject',
              onClick: () => updateAppointmentStatus(appt.id, 'REJECTED'),
            })
          );
        }

        if (isDoctor && (appt.status === 'ACCEPTED' || appt.status === 'COMPLETED')) {
          actions.push(
            el('button', {
              type: 'button',
              className: 'btn btn-outline btn-sm',
              textContent: 'View Patient',
              onClick: () => openPatientRecordModal(appt),
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-outline btn-sm',
              textContent: `Notes (${appt.noteCount ?? 0})`,
              onClick: () => openNotesModal(appt),
            })
          );
        }

        if (isDoctor && appt.status === 'ACCEPTED') {
          actions.push(
            el('button', {
              type: 'button',
              className: 'btn btn-primary btn-sm',
              textContent: 'Mark Completed',
              onClick: () => updateAppointmentStatus(appt.id, 'COMPLETED'),
            })
          );
        }

        if (!isDoctor && (appt.status === 'ACCEPTED' || appt.status === 'COMPLETED' || (appt.noteCount ?? 0) > 0)) {
          actions.push(
            el('button', {
              type: 'button',
              className: 'btn btn-outline btn-sm',
              textContent: `View Notes (${appt.noteCount ?? 0})`,
              onClick: () => openNotesModal(appt),
            })
          );
        }

        const card = el('article', { className: 'card item-card' }, [
          el('div', { className: 'item-main' }, [
            el('div', { className: 'item-title-row' }, [
              el('h3', { className: 'item-title', textContent: heading }),
              el('span', { className: statusBadgeClass(appt.status), textContent: appt.status }),
            ]),
            el('p', {
              className: 'item-meta',
              textContent: `#${appt.id} · ${formatDateTime(appt.appointmentDate)}`,
            }),
            el('p', { className: 'item-reason', textContent: appt.reason }),
          ]),
          actions.length ? el('div', { className: 'item-actions' }, actions) : null,
        ]);

        listEl.appendChild(card);
      }

      renderPagination(pagEl, res.pagination, (page) => {
        state.appointmentPage = page;
        loadAppointments();
      });
    } catch (err) {
      listEl.innerHTML = '';
      listEl.appendChild(el('div', { className: 'empty-state', textContent: err.message }));
      pagEl.hidden = true;
    }
  }

  async function updateAppointmentStatus(appointmentId, status) {
    try {
      const payload = await apiFetch(`/api/appointments/${appointmentId}/status`, {
        method: 'PATCH',
        body: { status },
      });
      showToast(
        `Appointment #${appointmentId} marked ${status}.${formatNotificationSuffix(payload.notification)}`,
        'success'
      );
      loadAppointments();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // ---------- Doctor: View Patient Profile & Reports ----------
  async function openPatientRecordModal(appt) {
    const body = el('div', {}, [
      el('p', { className: 'muted-text', textContent: 'Loading patient health profile and reports…' }),
    ]);
    openModal(`Patient Record — ${appt.patientName}`, body);

    try {
      const [profileRes, reportsRes] = await Promise.all([
        apiFetch(`/api/patients/${appt.patientId}/profile`),
        apiFetch(`/api/patients/${appt.patientId}/reports`),
      ]);
      const p = profileRes.data;
      const reports = reportsRes.data;

      body.innerHTML = '';
      body.appendChild(
        el('div', { className: 'detail-grid' }, [
          el('div', {}, [
            el('div', { className: 'detail-label', textContent: 'Patient' }),
            el('div', { className: 'detail-value', textContent: p.name }),
          ]),
          el('div', {}, [
            el('div', { className: 'detail-label', textContent: 'Email' }),
            el('div', { className: 'detail-value', textContent: p.email }),
          ]),
          el('div', {}, [
            el('div', { className: 'detail-label', textContent: 'Date of Birth' }),
            el('div', { className: 'detail-value', textContent: p.dateOfBirth || 'Not provided' }),
          ]),
          el('div', {}, [
            el('div', { className: 'detail-label', textContent: 'Blood Group' }),
            el('div', { className: 'detail-value', textContent: p.bloodGroup || 'Not provided' }),
          ]),
          el('div', { className: 'detail-item-wide' }, [
            el('div', { className: 'detail-label', textContent: 'Allergies' }),
            el('div', { className: 'detail-value', textContent: p.allergies || 'None listed' }),
          ]),
        ])
      );

      body.appendChild(el('h4', { className: 'section-heading', textContent: 'Medical Reports' }));

      if (!reports.length) {
        body.appendChild(el('p', { className: 'muted-text', textContent: 'No medical reports uploaded yet.' }));
      } else {
        const list = el('div', { className: 'card-list' });
        for (const r of reports) {
          list.appendChild(
            el('div', { className: 'note-item' }, [
              el('div', { className: 'item-card' }, [
                el('div', {}, [
                  el('div', { className: 'item-title', textContent: r.title }),
                  el('div', {
                    className: 'item-meta',
                    textContent: `${r.originalName} · ${formatFileSize(r.fileSize)} · ${formatDateTime(r.createdAt)}`,
                  }),
                ]),
                el('button', {
                  type: 'button',
                  className: 'btn btn-outline btn-sm',
                  textContent: 'Download',
                  onClick: () => downloadAuthorizedReport(r),
                }),
              ]),
            ])
          );
        }
        body.appendChild(list);
      }
    } catch (err) {
      body.innerHTML = '';
      body.appendChild(el('p', { className: 'form-error', textContent: err.message }));
    }
  }

  // ---------- Appointment Notes Modal ----------
  async function openNotesModal(appt) {
    const isDoctor = state.user.role === 'DOCTOR';
    const container = el('div', {}, [
      el('p', { className: 'muted-text', textContent: 'Loading notes…' }),
    ]);
    openModal(
      isDoctor ? `Doctor Notes — ${appt.patientName} (#${appt.id})` : `Doctor Notes — ${appt.doctorName} (#${appt.id})`,
      container
    );

    async function refreshNotes() {
      try {
        const res = await apiFetch(`/api/appointments/${appt.id}/notes`);
        const notes = res.data;
        container.innerHTML = '';

        const listEl = el('div', { className: 'note-list' });
        if (!notes.length) {
          listEl.appendChild(
            el('p', {
              className: 'muted-text',
              textContent: isDoctor
                ? 'No notes added yet. Add at least one note before marking this appointment COMPLETED.'
                : 'No doctor notes have been posted for this appointment yet.',
            })
          );
        } else {
          for (const note of notes) {
            const noteEl = el('div', { className: 'note-item' }, [
              el('p', { className: 'note-content', textContent: note.content }),
              el('div', { className: 'note-footer' }, [
                el('span', {
                  className: 'muted-text',
                  textContent: `${note.doctorName || 'Doctor'} · ${formatDateTime(note.updatedAt || note.createdAt)}`,
                }),
                isDoctor
                  ? el('div', { className: 'item-actions' }, [
                      el('button', {
                        type: 'button',
                        className: 'btn btn-outline btn-sm',
                        textContent: 'Edit',
                        onClick: () => startInlineEdit(noteEl, note),
                      }),
                      el('button', {
                        type: 'button',
                        className: 'btn btn-danger btn-sm',
                        textContent: 'Delete',
                        onClick: async () => {
                          try {
                            await apiFetch(`/api/appointments/${appt.id}/notes/${note.id}`, {
                              method: 'DELETE',
                            });
                            showToast('Note deleted.', 'success');
                            await refreshNotes();
                            loadAppointments();
                          } catch (err) {
                            showToast(err.message, 'error');
                          }
                        },
                      }),
                    ])
                  : null,
              ]),
            ]);
            listEl.appendChild(noteEl);
          }
        }
        container.appendChild(listEl);

        if (isDoctor && (appt.status === 'ACCEPTED' || appt.status === 'COMPLETED')) {
          const input = el('textarea', {
            rows: 3,
            required: true,
            maxlength: 5000,
            placeholder: 'Write consultation findings, diagnosis, or follow-up plan…',
          });
          const errEl = el('p', { className: 'form-error', hidden: true });
          const addBtn = el('button', {
            type: 'submit',
            className: 'btn btn-primary btn-sm',
            textContent: 'Add Note',
          });
          const form = el(
            'form',
            {
              className: 'form-stack',
              onSubmit: async (event) => {
                event.preventDefault();
                setError(errEl, '');
                addBtn.disabled = true;
                try {
                  await apiFetch(`/api/appointments/${appt.id}/notes`, {
                    method: 'POST',
                    body: { content: input.value.trim() },
                  });
                  showToast('Note added.', 'success');
                  await refreshNotes();
                  loadAppointments();
                } catch (err) {
                  setError(errEl, err.message);
                } finally {
                  addBtn.disabled = false;
                }
              },
            },
            [
              el('hr', { className: 'sub-divider' }),
              el('div', { className: 'field' }, [
                el('label', { textContent: 'Add New Note' }),
                input,
              ]),
              errEl,
              el('div', { className: 'form-footer' }, [el('span'), addBtn]),
            ]
          );
          container.appendChild(form);
        }
      } catch (err) {
        container.innerHTML = '';
        container.appendChild(el('p', { className: 'form-error', textContent: err.message }));
      }
    }

    function startInlineEdit(noteEl, note) {
      const textarea = el('textarea', {
        rows: 3,
        required: true,
        maxlength: 5000,
      });
      textarea.value = note.content;
      const errEl = el('p', { className: 'form-error', hidden: true });
      const saveBtn = el('button', {
        type: 'submit',
        className: 'btn btn-primary btn-sm',
        textContent: 'Save',
      });

      const editForm = el(
        'form',
        {
          className: 'form-stack',
          onSubmit: async (event) => {
            event.preventDefault();
            setError(errEl, '');
            saveBtn.disabled = true;
            try {
              await apiFetch(`/api/appointments/${appt.id}/notes/${note.id}`, {
                method: 'PATCH',
                body: { content: textarea.value.trim() },
              });
              showToast('Note updated.', 'success');
              await refreshNotes();
            } catch (err) {
              setError(errEl, err.message);
            } finally {
              saveBtn.disabled = false;
            }
          },
        },
        [
          textarea,
          errEl,
          el('div', { className: 'item-actions' }, [
            saveBtn,
            el('button', {
              type: 'button',
              className: 'btn btn-outline btn-sm',
              textContent: 'Cancel',
              onClick: refreshNotes,
            }),
          ]),
        ]
      );

      noteEl.innerHTML = '';
      noteEl.appendChild(editForm);
      textarea.focus();
    }

    await refreshNotes();
  }

  // ---------- Patient: Medical Reports ----------
  async function loadReports() {
    const listEl = $('reports-list');
    listEl.innerHTML = '';
    listEl.appendChild(el('div', { className: 'empty-state', textContent: 'Loading reports…' }));

    try {
      const res = await apiFetch('/api/reports');
      listEl.innerHTML = '';

      if (!res.data.length) {
        listEl.appendChild(
          el('div', {
            className: 'empty-state',
            textContent: 'No medical reports uploaded yet.',
          })
        );
        return;
      }

      for (const report of res.data) {
        listEl.appendChild(
          el('article', { className: 'card item-card' }, [
            el('div', { className: 'item-main' }, [
              el('h3', { className: 'item-title', textContent: report.title }),
              el('p', {
                className: 'item-meta',
                textContent: `${report.originalName} · ${report.mimeType} · ${formatFileSize(report.fileSize)} · Uploaded ${formatDateTime(report.createdAt)}`,
              }),
            ]),
            el('div', { className: 'item-actions' }, [
              el('button', {
                type: 'button',
                className: 'btn btn-outline btn-sm',
                textContent: 'Download',
                onClick: () => downloadAuthorizedReport(report),
              }),
              el('button', {
                type: 'button',
                className: 'btn btn-danger btn-sm',
                textContent: 'Delete',
                onClick: () => deleteReport(report),
              }),
            ]),
          ])
        );
      }
    } catch (err) {
      listEl.innerHTML = '';
      listEl.appendChild(el('div', { className: 'empty-state', textContent: err.message }));
    }
  }

  async function handleUploadReport(event) {
    event.preventDefault();
    const errorEl = $('report-upload-error');
    const btn = $('report-upload-btn');
    setError(errorEl, '');

    const title = $('report-title').value.trim();
    const fileInput = $('report-file');
    const file = fileInput.files && fileInput.files[0];
    if (!file) {
      setError(errorEl, 'Please choose a PDF, JPG, or PNG file.');
      return;
    }

    const formData = new FormData();
    formData.append('title', title);
    formData.append('file', file);

    btn.disabled = true;
    try {
      await apiFetch('/api/reports', {
        method: 'POST',
        body: formData,
      });
      $('report-upload-form').reset();
      showToast('Medical report uploaded.', 'success');
      loadReports();
    } catch (err) {
      setError(errorEl, err.message);
    } finally {
      btn.disabled = false;
    }
  }

  async function deleteReport(report) {
    if (!window.confirm(`Delete "${report.title}" permanently?`)) return;
    try {
      await apiFetch(`/api/reports/${report.id}`, { method: 'DELETE' });
      showToast('Medical report deleted.', 'success');
      loadReports();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // ---------- Patient: Health Profile ----------
  async function loadProfile() {
    setError($('profile-error'), '');
    try {
      const res = await apiFetch('/api/patients/me/profile');
      const p = res.data;
      $('profile-name').value = p.name || '';
      $('profile-email').value = p.email || '';
      $('profile-dob').value = p.dateOfBirth || '';
      $('profile-blood-group').value = p.bloodGroup || '';
      $('profile-allergies').value = p.allergies || '';
      $('profile-updated-at').textContent = p.updatedAt
        ? `Last updated: ${formatDateTime(p.updatedAt)}`
        : '';
    } catch (err) {
      setError($('profile-error'), err.message);
    }
  }

  async function handleSaveProfile(event) {
    event.preventDefault();
    const errorEl = $('profile-error');
    const saveBtn = $('profile-save-btn');
    setError(errorEl, '');
    saveBtn.disabled = true;

    try {
      const res = await apiFetch('/api/patients/me/profile', {
        method: 'PATCH',
        body: {
          dateOfBirth: $('profile-dob').value || null,
          bloodGroup: $('profile-blood-group').value || null,
          allergies: $('profile-allergies').value.trim() || null,
        },
      });
      $('profile-updated-at').textContent = res.data.updatedAt
        ? `Last updated: ${formatDateTime(res.data.updatedAt)}`
        : '';
      showToast('Health profile saved.', 'success');
    } catch (err) {
      setError(errorEl, err.message);
    } finally {
      saveBtn.disabled = false;
    }
  }

  // ---------- Event Bindings ----------
  function bindEvents() {
    for (const btn of document.querySelectorAll('[data-auth-tab]')) {
      btn.addEventListener('click', () => switchAuthTab(btn.dataset.authTab));
    }

    $('reg-role').addEventListener('change', () => {
      const isDoctor = $('reg-role').value === 'DOCTOR';
      $('reg-spec-field').hidden = !isDoctor;
      $('reg-specialization').required = isDoctor;
    });

    $('login-form').addEventListener('submit', handleLogin);
    $('register-form').addEventListener('submit', handleRegister);

    $('logout-btn').addEventListener('click', () => {
      clearSession();
      showAuthView();
      showToast('Signed out.');
    });

    $('refresh-appointments-btn').addEventListener('click', loadAppointments);
    for (const chip of document.querySelectorAll('[data-status-filter]')) {
      chip.addEventListener('click', () => {
        for (const c of document.querySelectorAll('[data-status-filter]')) {
          c.classList.toggle('active', c === chip);
        }
        state.appointmentFilter = chip.dataset.statusFilter;
        state.appointmentPage = 1;
        loadAppointments();
      });
    }

    $('doctor-search-form').addEventListener('submit', (event) => {
      event.preventDefault();
      state.doctorSearch = $('doctor-search-input').value.trim();
      state.doctorPage = 1;
      loadDoctors();
    });
    $('doctor-search-clear').addEventListener('click', () => {
      $('doctor-search-input').value = '';
      state.doctorSearch = '';
      state.doctorPage = 1;
      loadDoctors();
    });

    $('report-upload-form').addEventListener('submit', handleUploadReport);
    $('refresh-reports-btn').addEventListener('click', loadReports);
    $('profile-form').addEventListener('submit', handleSaveProfile);

    $('modal-close-btn').addEventListener('click', closeModal);
    $('modal-overlay').addEventListener('click', (event) => {
      if (event.target === $('modal-overlay')) closeModal();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !$('modal-overlay').hidden) {
        closeModal();
      }
    });
  }

  // ---------- Bootstrap ----------
  async function init() {
    bindEvents();
    checkHealth();

    if (state.token) {
      try {
        const res = await apiFetch('/api/auth/me');
        state.user = res.user;
        showAppView();
        return;
      } catch {
        clearSession();
      }
    }

    showAuthView();
  }

  init();
})();
