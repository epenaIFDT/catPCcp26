document.addEventListener('DOMContentLoaded', () => {
  initApp();
});

async function initApp() {
  const session = requireAuth();
  if (!session) return;

  const userEl = document.getElementById('user-name');
  if (userEl) userEl.textContent = session.nombre;

  // No se espera (el catálogo sigue cargando en paralelo detrás del
  // overlay, que tapa toda la interacción si hay una encuesta pendiente).
  checkEncuestaGate(session);

  // Botón de gestión: solo para admins, y solo en local (admin-local/ no existe
  // en el sitio publicado, ya que está excluido del repo con .gitignore).
  const isLocalHost = ['localhost', '127.0.0.1'].includes(location.hostname);
  const adminLink = document.getElementById('admin-link');
  if (adminLink && session.rol === 'admin' && isLocalHost) {
    adminLink.style.display = 'inline-flex';
  }

  try {
    await loadProducts();
  } catch (e) {
    showLoadError(e.message);
    return;
  }
  populateFilters();
  refreshFilterCounts();

  const range = getPriceRange();
  const minEl = document.getElementById('price-min');
  const maxEl = document.getElementById('price-max');
  if (minEl) minEl.placeholder = `$${range.min}`;
  if (maxEl) maxEl.placeholder = `$${range.max}`;

  // El filtro por defecto (solo vigentes) se aplica antes del primer render.
  setupVigenciaFilter();
  const ctx = getFilterContext();
  filteredProducts = allProducts.filter(p => productMatchesFilters(p, ctx, null));

  renderProducts(true);
  updateSelectAllUI();
  setupEventListeners();
  setupInfiniteScroll();
}

// Totales en los botones de vigencia. Si el catálogo no trae la marca
// "vigente", se oculta el control (y el filtro no descarta nada).
function setupVigenciaFilter() {
  const control = document.getElementById('vigencia-filter');
  if (!control) return;
  if (!allProducts.some(p => typeof p.vigente === 'boolean')) {
    control.style.display = 'none';
    return;
  }
  const noVigentes = allProducts.filter(p => p.vigente === false).length;
  document.getElementById('vigencia-count-si').textContent = `(${allProducts.length - noVigentes})`;
  document.getElementById('vigencia-count-no').textContent = `(${noVigentes})`;
}

function populateFilters() {
  MULTI_FILTER_KEYS.forEach(mf => {
    const field = mf.field === null ? 'categoria' : mf.field;
    renderFilterPanel(mf.key, mf.label, getUniqueValues(field));
  });
}

// Panel de checkboxes de un filtro (selección múltiple)
function renderFilterPanel(key, label, options) {
  const panel = document.getElementById('panel-' + key);
  if (!panel) return;

  const valid = options.filter(opt => opt && opt !== 'NO');
  panel.innerHTML = '';

  const header = document.createElement('div');
  header.className = 'filter-panel-header';
  const title = document.createElement('span');
  title.textContent = label;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'filter-panel-close';
  closeBtn.textContent = '✕';
  closeBtn.addEventListener('click', closeAllFilterPanels);
  header.appendChild(title);
  header.appendChild(closeBtn);
  panel.appendChild(header);

  if (valid.length === 0) {
    const p = document.createElement('p');
    p.className = 'filter-empty';
    p.textContent = 'Sin opciones disponibles';
    panel.appendChild(p);
    return;
  }

  // Buscador dentro del panel (procesador/RAM/almacenamiento/SO/software/
  // gabinete/fuente/video/chipset — ver MULTI_FILTER_KEYS.searchable).
  // Categoría no lo necesita, tiene pocas opciones.
  const isSearchable = MULTI_FILTER_KEYS.find(mf => mf.key === key)?.searchable;
  if (isSearchable) {
    const searchWrap = document.createElement('div');
    searchWrap.className = 'filter-search-wrap';
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.id = 'filter-search-' + key;
    searchInput.className = 'filter-search-input';
    searchInput.placeholder = `Buscar en ${label}...`;
    searchInput.setAttribute('aria-label', `Buscar en ${label}`);
    searchInput.addEventListener('input', () => filterPanelOptions(key));
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && searchInput.value) {
        e.stopPropagation();
        searchInput.value = '';
        filterPanelOptions(key);
      }
    });
    searchWrap.appendChild(searchInput);
    panel.appendChild(searchWrap);
  }

  const emptyMsg = document.createElement('p');
  emptyMsg.className = 'filter-search-empty';
  emptyMsg.style.display = 'none';
  emptyMsg.setAttribute('role', 'status');
  emptyMsg.setAttribute('aria-live', 'polite');
  emptyMsg.textContent = 'Ningún valor coincide con la búsqueda.';
  panel.appendChild(emptyMsg);

  const list = document.createElement('div');
  list.className = 'filter-panel-list';

  valid.forEach(opt => {
    const item = document.createElement('label');
    item.className = 'filter-checkbox-item';
    item.title = opt;

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = opt;
    input.checked = activeFilters[key].has(opt);
    input.addEventListener('change', () => toggleFilterValue(key, opt, input.checked));

    const span = document.createElement('span');
    span.className = 'filter-option-label';
    span.textContent = shortText(opt, 40);

    const countSpan = document.createElement('span');
    countSpan.className = 'filter-option-count';

    item.appendChild(input);
    item.appendChild(span);
    item.appendChild(countSpan);
    list.appendChild(item);
  });

  const footer = document.createElement('div');
  footer.className = 'filter-panel-footer';
  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'filter-panel-clear';
  clearBtn.textContent = 'Limpiar esta selección';
  clearBtn.addEventListener('click', () => clearFilterCategory(key));
  footer.appendChild(clearBtn);

  panel.appendChild(list);
  panel.appendChild(footer);
}

// ============================================
// DROPDOWNS DE FILTRO (abrir/cerrar)
// ============================================
function toggleFilterPanel(key) {
  const panel = document.getElementById('panel-' + key);
  const btn = document.getElementById('btn-' + key);
  if (!panel) return;
  const isOpen = panel.classList.contains('show');
  closeAllFilterPanels();
  if (!isOpen) {
    panel.classList.add('show');
    btn?.classList.add('open');
  }
}

function closeAllFilterPanels() {
  document.querySelectorAll('.filter-dropdown-panel.show').forEach(p => p.classList.remove('show'));
  document.querySelectorAll('.filter-dropdown-btn.open').forEach(b => b.classList.remove('open'));
}

function updateFilterButtonBadge(key) {
  const count = activeFilters[key].size;
  const badge = document.getElementById('count-' + key);
  const btn = document.getElementById('btn-' + key);
  if (badge) {
    badge.textContent = count;
    badge.style.display = count > 0 ? 'inline-flex' : 'none';
  }
  btn?.classList.toggle('active', count > 0);
}

function syncPillUI(key) {
  document.querySelectorAll(`.pill-filter[data-filter="${key}"] .pill-btn`).forEach(btn => {
    btn.classList.toggle('active', btn.dataset.value === activeFilters[key]);
  });
}

// ============================================
// CHIPS DE FILTROS ACTIVOS
// ============================================
const BOOL_FILTER_LABELS = { lan: 'LAN', wlan: 'WLAN', hdmi: 'HDMI', vga: 'VGA', optica: 'U. Óptica' };

function renderActiveFilterChips() {
  const container = document.getElementById('active-filters-bar');
  const clearBtn = document.getElementById('btn-clear-filters');
  if (!container) return;

  const chips = [];
  MULTI_FILTER_KEYS.forEach(f => {
    activeFilters[f.key].forEach(value => {
      chips.push({ type: 'multi', key: f.key, value, label: `${f.label}: ${shortText(value, 25)}` });
    });
  });
  Object.keys(BOOL_FILTER_LABELS).forEach(key => {
    if (activeFilters[key]) {
      chips.push({ type: 'bool', key, label: `${BOOL_FILTER_LABELS[key]}: ${activeFilters[key] === 'si' ? 'Con' : 'Sin'}` });
    }
  });

  if (activeFilters.vigencia !== VIGENCIA_DEFAULT) {
    chips.push({ type: 'bool', key: 'vigencia', label: activeFilters.vigencia === 'no' ? 'No vigentes' : 'Vigentes y no vigentes' });
  }

  container.innerHTML = '';

  if (chips.length === 0) {
    container.style.display = 'none';
    if (clearBtn) clearBtn.style.display = 'none';
    return;
  }

  container.style.display = 'flex';
  if (clearBtn) clearBtn.style.display = 'inline-flex';

  chips.forEach(chip => {
    const span = document.createElement('span');
    span.className = 'filter-chip';
    span.append(chip.label + ' ');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '✕';
    btn.addEventListener('click', () => {
      if (chip.type === 'multi') removeFilterValue(chip.key, chip.value);
      else clearBoolFilter(chip.key);
    });

    span.appendChild(btn);
    container.appendChild(span);
  });
}

function setupEventListeners() {
  // Filtros de selección múltiple (abrir/cerrar panel)
  document.querySelectorAll('.filter-dropdown-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const key = btn.closest('.filter-dropdown').dataset.filter;
      toggleFilterPanel(key);
    });
  });

  // Cerrar paneles al hacer click fuera
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.filter-dropdown')) closeAllFilterPanels();
  });

  // Filtros avanzados (pills Todos/Con/Sin)
  document.querySelectorAll('.pill-filter').forEach(group => {
    const key = group.dataset.filter;
    group.querySelectorAll('.pill-btn').forEach(btn => {
      btn.addEventListener('click', () => setBoolFilter(key, btn.dataset.value));
    });
  });

  // Limpiar todos los filtros
  document.getElementById('btn-clear-filters')?.addEventListener('click', clearAllFilters);

  // Búsqueda con debounce mejorado (400ms)
  const searchInput = document.getElementById('search-input');
  if (searchInput) {
    searchInput.addEventListener('input', debounce(applyFilters, 400));
  }

  // Precio
  ['price-min', 'price-max'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', applyFilters);
  });

  // Ordenar
  const sortEl = document.getElementById('sort-by');
  if (sortEl) {
    sortEl.addEventListener('change', () => {
      applySort();
      renderProducts(true);
    });
  }

  // Filtros avanzados (mostrar/ocultar sección)
  const toggleBtn = document.getElementById('filters-toggle');
  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      document.getElementById('filters-advanced').classList.toggle('show');
    });
  }

  // Cargar más
  const loadMoreBtn = document.getElementById('btn-load-more');
  if (loadMoreBtn) {
    loadMoreBtn.addEventListener('click', renderNextPage);
  }

  // Selección
  document.getElementById('btn-whatsapp')?.addEventListener('click', shareWhatsApp);
  document.getElementById('btn-copy-summary')?.addEventListener('click', copySummary);
  document.getElementById('btn-clear-selection')?.addEventListener('click', clearSelection);

  const selectAllCb = document.getElementById('select-all-filtered');
  if (selectAllCb) {
    selectAllCb.addEventListener('change', () => toggleSelectAllFiltered(selectAllCb.checked));
  }

  document.getElementById('btn-apply-bulk-qty')?.addEventListener('click', applyBulkQuantity);
}

// ============================================
// INFINITE SCROLL
// ============================================
function setupInfiniteScroll() {
  const sentinel = document.getElementById('scroll-sentinel');
  if (!sentinel) return;

  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting && displayedCount < filteredProducts.length) {
        renderNextPage();
      }
    });
  }, { rootMargin: '200px' });

  observer.observe(sentinel);
}

// ============================================
// RENDER OPTIMIZADO
// ============================================
function renderProducts(reset = false) {
  const container = document.getElementById('products-grid');
  if (!container) return;

  if (reset) {
    resetPagination();
    container.innerHTML = '';

    if (filteredProducts.length === 0) {
      container.innerHTML = `
        <div class="empty-state" style="grid-column: 1/-1;">
          <div class="icon">🔍</div>
          <h3>Sin resultados</h3>
          <p>Intenta ajustar los filtros de búsqueda</p>
          ${noVigentesHintHTML()}
        </div>`;
      updateResultsCount();
      updateLoadMoreButton();
      return;
    }

    renderNextPage();
  }
}

// Con "Vigentes" activo, avisa si lo buscado existe pero no está vigente
// (si no, parecería que el producto no existe en el catálogo).
function noVigentesHintHTML() {
  if (activeFilters.vigencia !== 'si') return '';
  const ctx = getFilterContext();
  const n = allProducts.filter(p => p.vigente === false && productMatchesFilters(p, ctx, 'vigencia')).length;
  if (n === 0) return '';
  return `<p>Hay ${n} producto(s) no vigente(s) que coinciden.</p>
          <button type="button" class="btn btn-outline btn-sm" onclick="setBoolFilter('vigencia', 'no')">Ver no vigentes</button>`;
}

function debounce(fn, delay) {
  let timer;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
}

// loadProducts() lanza si el fetch/lectura del catálogo falla (red caída,
// 404, respuesta no-JSON) — sin esto la página quedaba en blanco con una
// excepción sin capturar en la consola, sin ningún mensaje para el cliente.
function showLoadError(message) {
  showLoading(false);
  const container = document.getElementById('products-grid');
  if (container) {
    container.innerHTML = `
      <div class="empty-state" style="grid-column: 1/-1;">
        <div class="icon">⚠️</div>
        <h3>No se pudo cargar el catálogo</h3>
        <p>${message || 'Ocurrió un problema al cargar los productos.'}</p>
        <button class="btn btn-outline btn-sm" onclick="location.reload()">🔄 Reintentar</button>
      </div>`;
  }
  const countEl = document.getElementById('results-count');
  if (countEl) countEl.textContent = '';
}

