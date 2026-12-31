// @ts-nocheck
/** Global SteamOS settings search — indexes panels, media library, snapshots. */

type SdSearchSettingHit = {
  kind: 'setting';
  sectionId: string;
  sectionName: string;
  groupTitle: string;
  label: string;
  desc: string;
  row: HTMLElement;
};

type SdSearchMediaHit = {
  kind: 'media';
  sectionId: 'media';
  sectionName: string;
  groupTitle: string;
  label: string;
  desc: string;
  mediaId: number;
  item: any;
};

type SdSearchSnapshotHit = {
  kind: 'snapshot';
  sectionId: 'state';
  sectionName: string;
  groupTitle: string;
  label: string;
  desc: string;
  appTitle: string;
  snapId: string | number;
  item: any;
};

type SdSearchHit = SdSearchSettingHit | SdSearchMediaHit | SdSearchSnapshotHit;

var steamos_search_prev_section = 'running';
var steamos_search_active = false;
var steamos_search_render_ctx = 0;

function sd_search_escape_html(text: any): string {
  return $('<span>').text(String(text == null ? '' : text)).html();
}

function sd_search_norm(text: any): string {
  return String(text == null ? '' : text).toLowerCase().replace(/\s+/g, ' ').trim();
}

function sd_search_matches(term: string, parts: any[]): boolean {
  if (!term) return false;
  var hay = sd_search_norm(parts.filter(Boolean).join(' '));
  var tokens = term.split(/\s+/).filter(Boolean);
  for (var i = 0; i < tokens.length; i++) {
    if (hay.indexOf(tokens[i]) < 0) return false;
  }
  return true;
}

function sd_search_section_name(sectionId: string): string {
  var nav = document.querySelector(
    '.sd-nav-item[data-sd-section="' + sectionId + '"] .sd-nav-label'
  ) as HTMLElement | null;
  if (nav && nav.textContent) return nav.textContent.trim();
  var panel = document.querySelector(
    '.sd-panel[data-sd-section="' + sectionId + '"] .sd-title'
  ) as HTMLElement | null;
  if (panel && panel.textContent) return panel.textContent.trim();
  return sectionId;
}

function sd_search_collect_settings(): SdSearchSettingHit[] {
  var hits: SdSearchSettingHit[] = [];
  var panels = document.querySelectorAll('.sd-panel[data-sd-section]');
  panels.forEach((panel: any) => {
    var sectionId = panel.getAttribute('data-sd-section');
    if (!sectionId || sectionId === 'search') return;
    var sectionName = sd_search_section_name(sectionId);
    var groups = panel.querySelectorAll(':scope > .sd-group');
    groups.forEach((group: any) => {
      var titleEl = group.querySelector(':scope > .sd-group-title');
      var groupTitle = titleEl && titleEl.textContent
        ? String(titleEl.textContent).trim()
        : '';
      var rows = group.querySelectorAll(':scope > .sd-row, :scope .sd-row');
      // Prefer direct children rows; fall back includes nested device rows etc.
      var direct = group.querySelectorAll(':scope > .sd-row');
      var list = direct.length ? direct : rows;
      list.forEach((row: any) => {
        if (!row || !row.classList || !row.classList.contains('sd-row')) return;
        if (row.hasAttribute('hidden') || row.closest('[hidden]:not(.sd-panel)')) return;
        if (row.classList.contains('sd-media-row') || row.classList.contains('sd-snap-row')) return;
        if (row.classList.contains('sd-search-hit')) return;
        if (row.closest('.sd-state-list')) return;
        var labelEl = row.querySelector('.sd-row-label');
        if (!labelEl) return;
        var label = String(labelEl.textContent || '').trim();
        if (!label) return;
        var descEl = row.querySelector('.sd-row-desc');
        var desc = descEl ? String(descEl.textContent || '').trim() : '';
        hits.push({
          kind: 'setting',
          sectionId: sectionId,
          sectionName: sectionName,
          groupTitle: groupTitle,
          label: label,
          desc: desc,
          row: row,
        });
      });
    });
  });
  return hits;
}

async function sd_search_collect_media(term: string): Promise<SdSearchMediaHit[]> {
  var hits: SdSearchMediaHit[] = [];
  try {
    var rows: any[] = await list_media_files();
    var sectionName = sd_search_section_name('media');
    for (var i = 0; i < rows.length; i++) {
      var item = rows[i];
      var label = String(item && item.name || 'File');
      var desc = typeof format_media_row_desc === 'function'
        ? format_media_row_desc(item)
        : '';
      if (!sd_search_matches(term, [label, desc, sectionName, 'Recent files', 'Library'])) {
        continue;
      }
      hits.push({
        kind: 'media',
        sectionId: 'media',
        sectionName: sectionName,
        groupTitle: 'Recent files',
        label: label,
        desc: desc,
        mediaId: item.id,
        item: item,
      });
    }
  } catch (e: any) {
    console.error(e);
  }
  return hits;
}

async function sd_search_collect_snapshots(term: string): Promise<SdSearchSnapshotHit[]> {
  var hits: SdSearchSnapshotHit[] = [];
  var sectionName = sd_search_section_name('state');
  try {
    if (typeof auto_snaps !== 'undefined' && auto_snaps && auto_snaps.length) {
      for (var z = 0; z < auto_snaps.length; z++) {
        var autoLabel = 'Auto snapshot';
        var taken = typeof format_snapshot_taken_at === 'function'
          ? format_snapshot_taken_at(auto_snap_times[z])
          : '';
        if (sd_search_matches(term, [autoLabel, taken, sectionName, 'Snapshots', 'auto'])) {
          var autoItem: any = {
            id: 'a' + z,
            internal_id: z,
            created: auto_snap_times[z],
          };
          hits.push({
            kind: 'snapshot',
            sectionId: 'state',
            sectionName: sectionName,
            groupTitle: 'Snapshots',
            label: autoLabel,
            desc: taken,
            appTitle: 'auto_save',
            snapId: autoItem.id,
            item: autoItem,
          });
        }
      }
    }
  } catch (e: any) {
    console.error(e);
  }
  try {
    var app_titles: any = await stored_app_titles();
    for (var t = 0; t < app_titles.length; t++) {
      var app_title = app_titles[t];
      try {
        var app_snaps: any = await get_snapshots_for_app_title(app_title);
        for (var s = 0; s < app_snaps.length; s++) {
          var snap = app_snaps[s];
          var label = String(snap.title || snap.name || app_title || 'Snapshot');
          var taken_at = typeof format_snapshot_taken_at === 'function'
            ? format_snapshot_taken_at(snap.created)
            : '';
          if (!sd_search_matches(term, [label, app_title, taken_at, sectionName, 'Snapshots'])) {
            continue;
          }
          hits.push({
            kind: 'snapshot',
            sectionId: 'state',
            sectionName: sectionName,
            groupTitle: 'Snapshots',
            label: label,
            desc: taken_at,
            appTitle: app_title,
            snapId: snap.id,
            item: snap,
          });
        }
      } catch (err: any) {
        console.error(err);
      }
    }
  } catch (e: any) {
    console.error(e);
  }
  return hits;
}

function sd_search_group_key(hit: SdSearchHit): string {
  var group = hit.groupTitle || 'General';
  return hit.sectionName.toUpperCase() + ' · ' + group.toUpperCase();
}

function sd_search_flash_row(row: HTMLElement) {
  row.classList.remove('sd-search-flash');
  // Force reflow so the animation restarts.
  void row.offsetWidth;
  row.classList.add('sd-search-flash');
  window.setTimeout(function () {
    row.classList.remove('sd-search-flash');
  }, 1200);
}

function steamos_jump_to_setting(hit: SdSearchSettingHit) {
  var input = document.getElementById('sd_section_search') as HTMLInputElement | null;
  if (input) input.value = '';
  steamos_search_active = false;
  steamos_search_prev_section = hit.sectionId;
  steamos_show_section(hit.sectionId);
  window.requestAnimationFrame(function () {
    try {
      hit.row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } catch (e: any) {
      hit.row.scrollIntoView(true);
    }
    sd_search_flash_row(hit.row);
    var focusable = hit.row.querySelector(
      'button, input, select, [tabindex="0"], .sd-dropdown'
    ) as HTMLElement | null;
    if (focusable && typeof focusable.focus === 'function') {
      try { focusable.focus(); } catch (e: any) {}
    }
  });
}

/** Clone a live settings row so Search matches native structure/controls. */
function sd_search_build_setting_row(hit: SdSearchSettingHit): HTMLElement {
  var row = hit.row.cloneNode(true) as HTMLElement;
  row.classList.add('sd-search-hit');
  row.setAttribute('role', 'button');
  if (!row.hasAttribute('tabindex')) row.tabIndex = 0;

  // Avoid duplicate document IDs while keeping label/for wiring intact.
  var suffix = '_s' + Math.random().toString(36).slice(2, 9);
  var idMap: Record<string, string> = {};
  row.querySelectorAll('[id]').forEach(function (el: any) {
    var oldId = el.id;
    if (!oldId) return;
    var neu = oldId + suffix;
    idMap[oldId] = neu;
    el.id = neu;
  });
  row.querySelectorAll('label[for]').forEach(function (lab: any) {
    var f = lab.getAttribute('for');
    if (f && idMap[f]) lab.setAttribute('for', idMap[f]);
  });
  row.querySelectorAll('[aria-labelledby]').forEach(function (el: any) {
    var ids = String(el.getAttribute('aria-labelledby') || '')
      .split(/\s+/)
      .filter(Boolean)
      .map(function (id: string) { return idMap[id] || id; });
    if (ids.length) el.setAttribute('aria-labelledby', ids.join(' '));
  });

  // Forward cloned controls to the original row's live controls.
  var origInputs = hit.row.querySelectorAll('input, select, textarea');
  var cloneInputs = row.querySelectorAll('input, select, textarea');
  for (var i = 0; i < cloneInputs.length && i < origInputs.length; i++) {
    (function (proxy: any, real: any) {
      if (proxy.type === 'checkbox' || proxy.type === 'radio') {
        proxy.checked = !!real.checked;
        proxy.addEventListener('click', function (ev: any) { ev.stopPropagation(); });
        proxy.addEventListener('change', function () {
          if (proxy.checked !== real.checked) real.click();
          window.setTimeout(function () { proxy.checked = !!real.checked; }, 0);
        });
      } else {
        proxy.value = real.value;
        proxy.addEventListener('click', function (ev: any) { ev.stopPropagation(); });
        proxy.addEventListener('change', function () {
          real.value = proxy.value;
          real.dispatchEvent(new Event('change', { bubbles: true }));
        });
        proxy.addEventListener('input', function () {
          real.value = proxy.value;
          real.dispatchEvent(new Event('input', { bubbles: true }));
        });
      }
    })(cloneInputs[i], origInputs[i]);
  }

  var origBtns = hit.row.querySelectorAll('button');
  var cloneBtns = row.querySelectorAll('button');
  for (var b = 0; b < cloneBtns.length && b < origBtns.length; b++) {
    (function (proxy: any, real: any) {
      // Leave dropdown toggles alone so Bootstrap's document data-api can open them.
      if (proxy.classList.contains('dropdown-toggle') ||
          proxy.getAttribute('data-toggle') === 'dropdown') {
        return;
      }
      proxy.addEventListener('click', function (ev: any) {
        ev.preventDefault();
        ev.stopPropagation();
        real.click();
      });
    })(cloneBtns[b], origBtns[b]);
  }

  var origItems = hit.row.querySelectorAll('a.dropdown-item, .dropdown-menu button, .dropdown-menu a');
  var cloneItems = row.querySelectorAll('a.dropdown-item, .dropdown-menu button, .dropdown-menu a');
  for (var d = 0; d < cloneItems.length && d < origItems.length; d++) {
    (function (proxy: any, real: any) {
      proxy.addEventListener('click', function (ev: any) {
        ev.preventDefault();
        ev.stopPropagation();
        try { hide_open_sd_dropdowns(); } catch (e: any) {}
        real.click();
      });
    })(cloneItems[d], origItems[d]);
  }

  var activate = function () { steamos_jump_to_setting(hit); };
  row.addEventListener('click', function (ev) {
    var t = ev.target as HTMLElement | null;
    if (t && t.closest('.sd-row-control, .dropdown-menu, button, input, select, a, label')) {
      return;
    }
    activate();
  });
  row.addEventListener('keydown', function (ev: any) {
    if (ev.key === 'Enter' || ev.key === ' ') {
      var t = ev.target as HTMLElement | null;
      if (t && t !== row && t.closest('button, input, select, a')) return;
      ev.preventDefault();
      activate();
    }
  });
  return row;
}

function sd_search_build_media_row(hit: SdSearchMediaHit): HTMLElement {
  var wrap = document.createElement('div');
  wrap.innerHTML = render_media_row_html(hit.item, 's');
  var row = wrap.firstElementChild as HTMLElement;
  row.classList.add('sd-search-hit');
  // Append first so bind_media_row can resolve ids, then return the node.
  return row;
}

function sd_search_bind_media_row(hit: SdSearchMediaHit) {
  bind_media_row(hit.item, 's');
}

function sd_search_build_snapshot_row(hit: SdSearchSnapshotHit): HTMLElement {
  var collector = get_data_collector('snapshots');
  var wrap = document.createElement('div');
  wrap.innerHTML = render_snapshot_row_html(hit.appTitle, hit.item, collector, 's');
  var row = wrap.firstElementChild as HTMLElement;
  row.classList.add('sd-search-hit');
  return row;
}

function sd_search_bind_snapshot_row(hit: SdSearchSnapshotHit) {
  var collector = get_data_collector('snapshots');
  bind_snapshot_row(hit.appTitle, hit.item, collector, 's');
}

function steamos_show_search_panel() {
  var panels = document.querySelectorAll('.sd-panel');
  panels.forEach((el: any) => {
    var on = el.getAttribute('data-sd-section') === 'search';
    el.classList.toggle('active', on);
    if (on) el.removeAttribute('hidden');
    else el.setAttribute('hidden', '');
  });
  document.querySelectorAll('.sd-nav-item[data-sd-section]').forEach((el: any) => {
    el.classList.remove('active');
  });
  const resume_btn = document.getElementById('button_resume');
  if (resume_btn) resume_btn.classList.remove('active');
  var content = document.querySelector('.sd-content');
  if (content) content.scrollTop = 0;
  steamos_active_section = 'search';
  steamos_search_active = true;
}

function steamos_exit_search_panel(restoreSection: any) {
  steamos_search_active = false;
  var target = restoreSection || steamos_search_prev_section || 'running';
  if (target === 'search') target = 'running';
  steamos_show_section(target);
}

async function steamos_render_search_results(rawTerm: string) {
  var term = sd_search_norm(rawTerm);
  var host = document.getElementById('sd_search_results');
  if (!host) return;

  steamos_search_render_ctx++;
  var ctx = steamos_search_render_ctx;

  var settingHits = sd_search_collect_settings().filter(function (hit) {
    return sd_search_matches(term, [
      hit.label,
      hit.desc,
      hit.sectionName,
      hit.groupTitle,
    ]);
  });

  host.innerHTML = '<div class="sd-inline-help">Searching…</div>';

  var mediaHits = await sd_search_collect_media(term);
  if (ctx !== steamos_search_render_ctx) return;
  var snapHits = await sd_search_collect_snapshots(term);
  if (ctx !== steamos_search_render_ctx) return;

  var all: SdSearchHit[] = ([] as SdSearchHit[]).concat(settingHits, mediaHits, snapHits);
  if (all.length === 0) {
    host.innerHTML =
      '<div class="sd-inline-help">No results for “' +
      sd_search_escape_html(rawTerm.trim()) +
      '”.</div>';
    return;
  }

  // Preserve section order as sidebar order, then group title.
  var sectionOrder: string[] = [];
  document.querySelectorAll('.sd-nav-item[data-sd-section]').forEach((btn: any) => {
    var id = btn.getAttribute('data-sd-section');
    if (id) sectionOrder.push(id);
  });
  all.sort(function (a, b) {
    var ai = sectionOrder.indexOf(a.sectionId);
    var bi = sectionOrder.indexOf(b.sectionId);
    if (ai < 0) ai = 999;
    if (bi < 0) bi = 999;
    if (ai !== bi) return ai - bi;
    var ag = a.groupTitle || '';
    var bg = b.groupTitle || '';
    if (ag !== bg) return ag < bg ? -1 : 1;
    return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
  });

  host.innerHTML = '';
  var currentKey = '';
  var groupEl: HTMLElement | null = null;
  var mediaToBind: SdSearchMediaHit[] = [];
  var snapToBind: SdSearchSnapshotHit[] = [];
  for (var i = 0; i < all.length; i++) {
    var hit = all[i];
    var key = sd_search_group_key(hit);
    if (key !== currentKey) {
      currentKey = key;
      groupEl = document.createElement('div');
      groupEl.className = 'sd-group';
      var title = document.createElement('div');
      title.className = 'sd-group-title';
      title.textContent = key;
      groupEl.appendChild(title);
      host.appendChild(groupEl);
    }
    if (!groupEl) continue;
    if (hit.kind === 'setting') {
      groupEl.appendChild(sd_search_build_setting_row(hit));
    } else if (hit.kind === 'media') {
      groupEl.appendChild(sd_search_build_media_row(hit));
      mediaToBind.push(hit);
    } else {
      groupEl.appendChild(sd_search_build_snapshot_row(hit));
      snapToBind.push(hit);
    }
  }
  // Bind after rows are in the document so getElementById resolves.
  for (var m = 0; m < mediaToBind.length; m++) sd_search_bind_media_row(mediaToBind[m]);
  for (var s = 0; s < snapToBind.length; s++) sd_search_bind_snapshot_row(snapToBind[s]);
}

function steamos_on_section_search_input() {
  var input = document.getElementById('sd_section_search') as HTMLInputElement | null;
  if (!input) return;
  var value = String(input.value || '');
  var trimmed = value.trim();

  if (trimmed.length === 0) {
    if (steamos_search_active || steamos_active_section === 'search') {
      steamos_exit_search_panel(steamos_search_prev_section);
    }
    return;
  }

  if (!steamos_search_active) {
    if (steamos_active_section && steamos_active_section !== 'search') {
      steamos_search_prev_section = steamos_active_section;
    }
    steamos_show_search_panel();
  } else {
    // Already searching — still activate/refresh on every change.
    steamos_show_search_panel();
  }
  steamos_render_search_results(value);
}

function setup_steamos_section_search() {
  var input = document.getElementById('sd_section_search') as HTMLInputElement | null;
  if (!input) return;

  input.addEventListener('input', steamos_on_section_search_input);
  input.addEventListener('change', steamos_on_section_search_input);
  input.addEventListener('search', steamos_on_section_search_input);

  // Sidebar navigation leaves search mode.
  document.querySelectorAll('.sd-nav-item[data-sd-section]').forEach((btn: any) => {
    btn.addEventListener('click', function () {
      if (!input) return;
      if (input.value) {
        input.value = '';
      }
      steamos_search_active = false;
    });
  });
}
