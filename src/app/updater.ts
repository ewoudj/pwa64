// @ts-nocheck
/** Classic host script — migrate off @ts-nocheck incrementally. */
function register_updater()
{
    const LAST_UPDATE_CHECK_KEY = 'last_update_check';
    let release_meta_by_label = Object.create(null);
    let network_release_meta = null;

    set_settings_cache_value = async function (key: any, value: any)
    {
        let settings = await caches.open('settings');
        await settings.put(key, new Response(value) );
    }
    get_settings_cache_value= async function (key: any)
    {
        try {
            let settings = await caches.open('settings');
            let response=await settings.match(key)
            if(response==undefined)
                return null;
            return await response.text();    
        }
        catch (e: any){
            console.error(e);
            return "can't read version";
        }
    }

    execute_update = async function() 
    {
        let current_version= await get_settings_cache_value('active_version');
        if(current_version == null)
        {//no version management then clear all caches
            let keys = await caches.keys();
            console.log('deleting cache files:'+keys);
            await Promise.all(keys.map((key: any) => caches.delete(key)));
        }
        if(typeof sw_version != 'undefined')
        {
            set_settings_cache_value('active_version', sw_version.cache_name);        
        }
        window.location.reload();
    }

    set_updates_nav_badge = function (visible: any) {
        let badge = document.getElementById('updates_nav_badge');
        let nav = document.querySelector('.sd-nav-item[data-sd-section="updates"]') as HTMLElement | null;
        if (!badge) return;
        if (visible) {
            badge.hidden = false;
            badge.setAttribute('aria-hidden', 'false');
            if (nav) {
                let base = nav.getAttribute('aria-label') || 'Updates';
                if (!base.includes('update available')) {
                    nav.setAttribute('aria-label', `${base} — update available`);
                }
                nav.removeAttribute('title');
            }
        } else {
            badge.hidden = true;
            badge.setAttribute('aria-hidden', 'true');
            if (nav) {
                nav.setAttribute('aria-label', 'Updates');
                nav.removeAttribute('title');
            }
        }
    }
    set_updates_nav_badge(false);

    has_installed_version=async function (cache_name: any){
        let cache_names=await caches.keys();
        for(c_name of cache_names)
            if(c_name == cache_name)
                return true;        
        return false;
    }
    get_current_ui_version = async function (){
        current_version = await get_settings_cache_value("active_version");
        
        current_ui='unkown';
        if(current_version != null)
        {
            current_ui=current_version.split('@')[1];
        }
    }

    /** Public label from a raw ui_version / cache ui segment (path suffix stripped). */
    format_ui_display_label = function (ui_raw: any) {
        let ui = String(ui_raw || '');
        let modern = ui.match(/^(v\d{2}\.\d{2}\.\d+\.\d+)/);
        if (modern) return modern[1];

        // Legacy cache names: 2026_12_14_slug… (+ optional path / uat suffix)
        let legacy = ui.match(/^(\d{4})_(\d{2})_(\d{2})(?:_(.+))?$/);
        if (legacy) {
            let yy = legacy[1].slice(-2);
            let mm = legacy[2];
            let day = String(parseInt(legacy[3], 10));
            let rest = legacy[4] || '';
            rest = rest.replace(/_productions\/.*$/, '').replace(/\/.*$/, '');
            rest = rest.replace(/_?uat$/i, '');
            let base = `v${yy}.${mm}.${day}`;
            return rest ? `${base} (${rest})` : base;
        }

        // Path-only leftovers or unknown — shorten aggressively
        let cut = ui.split('_productions')[0].split('/')[0];
        return cut || ui || 'unknown';
    }

    format_cache_version_label = function (cache_name: any) {
        let parts = String(cache_name || '').split('@');
        if (parts.length > 1) return format_ui_display_label(parts[1]);
        return format_ui_display_label(cache_name);
    }

    /** Numeric sort key: newer stamps sort higher. */
    version_sort_key = function (cache_name: any) {
        let ui = String(cache_name || '').split('@')[1] || String(cache_name || '');
        let modern = ui.match(/^v(\d{2})\.(\d{2})\.(\d+)\.(\d+)/);
        if (modern) {
            let year = 2000 + parseInt(modern[1], 10);
            let month = parseInt(modern[2], 10);
            let day = parseInt(modern[3], 10);
            let build = parseInt(modern[4], 10);
            return year * 1e10 + month * 1e8 + day * 1e6 + build;
        }
        let legacy = ui.match(/^(\d{4})_(\d{2})_(\d{2})/);
        if (legacy) {
            let year = parseInt(legacy[1], 10);
            let month = parseInt(legacy[2], 10);
            let day = parseInt(legacy[3], 10);
            return year * 1e10 + month * 1e8 + day * 1e6;
        }
        return 0;
    }

    format_release_datetime = function (iso: any) {
        if (!iso) return '';
        let d = new Date(iso);
        if (Number.isNaN(d.getTime())) return String(iso);
        try {
            return new Intl.DateTimeFormat('en-GB', {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZoneName: 'short',
            }).format(d);
        } catch (e: any) {
            return d.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
        }
    }

    remember_release_meta = function (ui_raw: any, meta: any) {
        let label = format_ui_display_label(ui_raw);
        if (!label || !meta) return;
        let prev = release_meta_by_label[label] || {};
        release_meta_by_label[label] = {
            released_at: meta.released_at || meta.releasedAt || prev.released_at || null,
            notes: meta.notes || prev.notes || '',
            ui_version: label,
        };
    }

    release_meta_for_ui = function (ui_raw: any) {
        let label = format_ui_display_label(ui_raw);
        return release_meta_by_label[label] || null;
    }

    release_datetime_for_cache = function (cache_name: any) {
        let ui = String(cache_name || '').split('@')[1] || '';
        let meta = release_meta_for_ui(ui);
        if (meta && meta.released_at) return format_release_datetime(meta.released_at);

        // Derive a UTC midnight stamp from the version date when notes meta is missing.
        let modern = ui.match(/^v(\d{2})\.(\d{2})\.(\d+)\.(\d+)/);
        if (modern) {
            let iso = `20${modern[1]}-${modern[2]}-${String(parseInt(modern[3], 10)).padStart(2, '0')}T00:00:00.000Z`;
            return format_release_datetime(iso);
        }
        let legacy = ui.match(/^(\d{4})_(\d{2})_(\d{2})/);
        if (legacy) {
            return format_release_datetime(`${legacy[1]}-${legacy[2]}-${legacy[3]}T00:00:00.000Z`);
        }
        return '';
    }

    compose_version_detail = function (ui_raw: any, opts: any) {
        opts = opts || {};
        let label = format_ui_display_label(ui_raw);
        let meta = release_meta_for_ui(ui_raw) || {};
        let when = meta.released_at ? format_release_datetime(meta.released_at) : '';
        let notes = opts.include_notes === false ? '' : String(meta.notes || '').trim();
        let status = opts.status_suffix ? String(opts.status_suffix) : '';
        let parts: string[] = [label];
        if (when) parts.push(when);
        let text = parts.join(' · ');
        if (status) text += ` (${status})`;
        if (notes) text += ` — ${notes}`;
        return text;
    }

    fetch_release_json = async function (bust: any) {
        try {
            let url = new URL('release.json', window.location.href);
            if (bust) url.searchParams.set('t', String(Date.now()));
            let res = await fetch(url.toString(), { cache: 'no-cache' });
            if (!res.ok) return null;
            let data = await res.json();
            if (data && data.ui_version) {
                remember_release_meta(data.ui_version, data);
                network_release_meta = {
                    ui_version: format_ui_display_label(data.ui_version),
                    released_at: data.released_at || null,
                    notes: data.notes || '',
                };
            }
            return data;
        } catch (e: any) {
            console.error(e);
            return null;
        }
    }

    parse_ui_version_from_sw_source = function (source: any) {
        let m = String(source || '').match(/const\s+ui_version\s*=\s*'([^']+)'/);
        return m ? m[1] : null;
    }

    parse_release_fields_from_sw_source = function (source: any) {
        let released = null;
        let notes = '';
        let rm = String(source || '').match(/const\s+ui_released_at\s*=\s*("([^"]*)"|'([^']*)')/);
        if (rm) released = rm[2] || rm[3] || null;
        let nm = String(source || '').match(/const\s+ui_release_notes\s*=\s*("((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)')/);
        if (nm) {
            let raw = nm[2] != null ? nm[2] : nm[3];
            try { notes = JSON.parse(`"${raw}"`); } catch (e: any) { notes = raw || ''; }
        }
        return { released_at: released, notes };
    }

    fetch_sw_network_version = async function () {
        try {
            let url = new URL('sw.js', window.location.href);
            url.searchParams.set('t', String(Date.now()));
            let res = await fetch(url.toString(), { cache: 'no-cache' });
            if (!res.ok) return null;
            let text = await res.text();
            let ui = parse_ui_version_from_sw_source(text);
            if (!ui) return null;
            let fields = parse_release_fields_from_sw_source(text);
            remember_release_meta(ui, fields);
            return {
                ui,
                label: format_ui_display_label(ui),
                released_at: fields.released_at,
                notes: fields.notes,
            };
        } catch (e: any) {
            console.error(e);
            return null;
        }
    }

    version_row_stem = function (cache_name: any) {
        return 'ver_' + String(cache_name || '').replace(/[^a-zA-Z0-9_-]/g, '_');
    }

    escape_html_text = function (value: any) {
        return String(value || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    render_installed_version_row_html = function (cache_name: any, is_active: any) {
        let stem = version_row_stem(cache_name);
        let label = escape_html_text(format_cache_version_label(cache_name));
        let cache_attr = escape_html_text(cache_name);
        let when = release_datetime_for_cache(cache_name);
        let more_icon = (typeof sd_row_more_icon_svg === 'string' && sd_row_more_icon_svg)
            ? sd_row_more_icon_svg
            : '<svg style="width:1.15em;height:1.15em" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d="M9.5 13a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zm0-5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zm0-5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z"/></svg>';
        let desc_bits: string[] = [];
        if (is_active) desc_bits.push('Active');
        if (when) desc_bits.push(when);
        let desc = desc_bits.length
            ? `<div class="sd-row-desc">${escape_html_text(desc_bits.join(' · '))}</div>`
            : '';
        return (
            `<div id="card_${stem}" class="sd-row sd-version-row" data-version-cache="${cache_attr}">`
            +`<div class="sd-row-text">`
                +`<div class="sd-row-label">${label}</div>`
                + desc
            +`</div>`
            +`<div class="sd-row-control sd-version-control">`
                +`<div class="sd-version-actions">`
                    +`<div class="dropdown">`
                        +`<button id="more_${stem}" type="button" class="btn btn-sm icon sd-icon-btn sd-dropdown dropdown-toggle sd-version-action sd-version-more" data-toggle="dropdown" data-display="static" aria-haspopup="true" aria-expanded="false" aria-label="More">${more_icon}</button>`
                        +`<div class="dropdown-menu dropdown-menu-right" aria-labelledby="more_${stem}">`
                            +`<a class="dropdown-item" href="#" data-version-action="activate">Activate</a>`
                            +`<a class="dropdown-item" href="#" data-version-action="delete-older">Delete older versions</a>`
                            +`<a class="dropdown-item" href="#" data-version-action="delete">Delete</a>`
                        +`</div>`
                    +`</div>`
                +`</div>`
            +`</div>`
            +`</div>`
        );
    }

    list_installed_cache_names = function (cache_names: any) {
        let listed: string[] = [];
        for (c_name of cache_names)
        {
            let name_parts=c_name.split('@');
            let ui_name= name_parts[1];
            if(!c_name.includes('@')) continue;
            if(!(
                location.pathname.startsWith("/uat") ?
                    ui_name.endsWith("uat")
                :
                    !ui_name.endsWith("uat")
            )) continue;
            listed.push(c_name);
        }
        listed.sort(function(a: any, b: any){
            let kb = version_sort_key(b);
            let ka = version_sort_key(a);
            if (kb !== ka) return kb - ka; // newest first
            return String(b).localeCompare(String(a));
        });
        return listed;
    }

    bind_installed_version_row = function (cache_name: any) {
        let stem = version_row_stem(cache_name);
        let more_btn = document.getElementById('more_' + stem);
        let menu = more_btn && more_btn.parentElement
            ? more_btn.parentElement.querySelector('.dropdown-menu')
            : null;
        if (!menu) return;
        menu.querySelectorAll('a.dropdown-item[data-version-action]').forEach(function(link: any){
            link.onclick = function(ev: any){
                ev.preventDefault();
                ev.stopPropagation();
                let action = link.getAttribute('data-version-action');
                try { hide_open_sd_dropdowns(); } catch (e: any) {}
                if (action === 'activate') {
                    activate_installed_version(cache_name);
                } else if (action === 'delete-older') {
                    delete_older_installed_versions(cache_name);
                } else if (action === 'delete') {
                    delete_installed_version(cache_name);
                }
            };
        });
    }

    activate_installed_version = function (cache_name: any) {
        if (!cache_name || cache_name === current_version) return;
        set_settings_cache_value("active_version", cache_name);
        window.location.reload();
    }

    refresh_installed_active_markers = function () {
        let remaining = document.querySelectorAll('#container_installed_versions .sd-version-row');
        remaining.forEach(function(el: any){
            let name = el.getAttribute('data-version-cache') || '';
            let text = el.querySelector('.sd-row-text');
            if (!text) return;
            let desc = text.querySelector('.sd-row-desc');
            let is_active = (name === current_version);
            let when = release_datetime_for_cache(name);
            let bits: string[] = [];
            if (is_active) bits.push('Active');
            if (when) bits.push(when);
            if (bits.length) {
                if (!desc) {
                    desc = document.createElement('div');
                    desc.className = 'sd-row-desc';
                    text.appendChild(desc);
                }
                desc.textContent = bits.join(' · ');
            } else if (desc) {
                desc.remove();
            }
        });
    }

    delete_installed_version = function (cache_name: any) {
        if (!cache_name) return;
        if (typeof sw_version !== 'undefined' && cache_name == sw_version.cache_name)
        {
            set_new_version_row(true, false, sw_version);
            set_check_version_row(false);
            set_updates_nav_badge(true);
        }
        caches.delete(cache_name);
        let row = document.querySelector(
            `#container_installed_versions .sd-version-row[data-version-cache="${CSS.escape(cache_name)}"]`
        ) as HTMLElement | null;
        if (row) row.remove();

        let remaining = document.querySelectorAll('#container_installed_versions .sd-version-row');
        if (current_version == cache_name)
        {
            // When removing the current active version, activate another installed version.
            if (remaining.length > 0)
            {
                // List is newest-first; prefer the newest remaining install.
                let first = remaining[0] as HTMLElement;
                let next = first.getAttribute('data-version-cache') || '';
                current_version = next;
                set_settings_cache_value("active_version", next);
            }
            else if (typeof sw_version !== 'undefined')
            {
                current_version = sw_version.cache_name;
                set_settings_cache_value("active_version", sw_version.cache_name);
            }
            else
            {
                current_version = null;
            }
            refresh_installed_active_markers();
        }
        show_browser_storage_info();
    }

    delete_older_installed_versions = async function (selected_cache_name: any) {
        if (!selected_cache_name) return;
        let cache_names = await caches.keys();
        let listed = list_installed_cache_names(cache_names);
        let selected_key = version_sort_key(selected_cache_name);
        let older = listed.filter(function(name: any){
            return name !== selected_cache_name && version_sort_key(name) < selected_key;
        });
        let selected_label = format_cache_version_label(selected_cache_name);
        if (!older.length) {
            alert(`There are no installed versions older than ${selected_label}.`);
            return;
        }
        let removes_active = older.indexOf(current_version) >= 0;
        let count = older.length;
        let msg = count === 1
            ? `Delete 1 installed version older than ${selected_label}? This cannot be undone.`
            : `Delete ${count} installed versions older than ${selected_label}? This cannot be undone.`;
        if (removes_active) {
            msg += ` The active version is among them and ${selected_label} will become active.`;
        }
        if (!confirm(msg)) return;

        for (let i = 0; i < older.length; i++) {
            await caches.delete(older[i]);
            let row = document.querySelector(
                `#container_installed_versions .sd-version-row[data-version-cache="${CSS.escape(older[i])}"]`
            ) as HTMLElement | null;
            if (row) row.remove();
        }

        if (removes_active) {
            current_version = selected_cache_name;
            await set_settings_cache_value('active_version', selected_cache_name);
            // Reload so the service worker serves the newly active cache.
            window.location.reload();
            return;
        }

        if (typeof sw_version !== 'undefined') {
            let newest_still_installed = await has_installed_version(sw_version.cache_name);
            if (!newest_still_installed && sw_version.cache_name !== current_version) {
                set_new_version_row(true, false, sw_version);
                set_check_version_row(false);
                set_updates_nav_badge(true);
            }
        }
        refresh_installed_active_markers();
        show_browser_storage_info();
    }

    fill_version_selector = function (cache_names: any) {
        let container = document.getElementById('container_installed_versions');
        if (!container) return;
        container.innerHTML = '';
        let listed = list_installed_cache_names(cache_names);
        for (let i = 0; i < listed.length; i++)
        {
            let c_name = listed[i];
            container.insertAdjacentHTML(
                'beforeend',
                render_installed_version_row_html(c_name, c_name == current_version)
            );
            bind_installed_version_row(c_name);
        }
    }

    set_active_version_desc = function (ui_raw: any, status_suffix: any) {
        let el = document.getElementById('active_version_desc');
        if (!el) return;
        el.textContent = compose_version_detail(ui_raw, {
            status_suffix: status_suffix,
            include_notes: true,
        });
    }

    set_new_version_row = function (visible: any, already_installed: any, version_info: any) {
        let row = document.getElementById('new_version_row');
        let label = document.getElementById('new_version_label');
        let desc = document.getElementById('new_version_desc');
        let btn = document.getElementById('activate_or_install') as HTMLButtonElement | null;
        if (!row || !label || !desc || !btn) return;
        if (!visible) {
            row.hidden = true;
            return;
        }
        row.hidden = false;
        if (already_installed) {
            label.textContent = 'Newest version (already installed)';
            btn.textContent = 'Activate';
        } else {
            label.textContent = 'New version available';
            btn.textContent = 'Install';
        }
        let ui = version_info && (version_info.ui || version_info.ui_version);
        if (version_info) {
            remember_release_meta(ui, {
                released_at: version_info.released_at,
                notes: version_info.notes,
            });
        }
        // Prefer network release.json notes when the label matches.
        if (network_release_meta && format_ui_display_label(ui) === network_release_meta.ui_version) {
            remember_release_meta(ui, network_release_meta);
        }
        desc.textContent = compose_version_detail(ui, { include_notes: true });
        btn.className = 'sd-btn sd-btn-accent';
        btn.style.display = '';
    }

    set_check_version_row = function (visible: any) {
        let row = document.getElementById('check_version_row');
        if (!row) return;
        row.hidden = !visible;
    }

    update_last_checked_desc = async function () {
        let desc = document.getElementById('check_version_desc');
        if (!desc) return;
        let raw = await get_settings_cache_value(LAST_UPDATE_CHECK_KEY);
        if (!raw || raw === "can't read version") {
            desc.textContent = 'Last checked — never';
            return;
        }
        desc.textContent = `Last checked ${format_release_datetime(raw)}`;
    }

    mark_update_checked_now = async function () {
        let iso = new Date().toISOString();
        await set_settings_cache_value(LAST_UPDATE_CHECK_KEY, iso);
        await update_last_checked_desc();
    }

    apply_sw_version_message = async function (data: any) {
        await get_current_ui_version();
        let cache_names=null;
        try{
            cache_names=await caches.keys();
        }
        catch (e: any)
        {
            console.error(e);
            return;
        }

        if (data) {
            remember_release_meta(data.ui, {
                released_at: data.released_at,
                notes: data.notes,
            });
        }

        fill_version_selector(cache_names);

        sw_version=data;
        if(!sw_version) return;

        if(sw_version.cache_name != current_version)
        {
            let new_version_already_installed=await has_installed_version(sw_version.cache_name);
            set_active_version_desc(current_ui, 'older');
            set_new_version_row(true, new_version_already_installed, sw_version);
            set_check_version_row(false);
            set_updates_nav_badge(true);
        }
        else
        {
            set_active_version_desc(current_ui, 'latest');
            set_new_version_row(false, false, null);
            set_check_version_row(true);
            await update_last_checked_desc();
            set_updates_nav_badge(false);
        }

        let activate_or_install_btn = document.getElementById('activate_or_install');
        if(activate_or_install_btn != null)
        {
            activate_or_install_btn.onclick = () => {
                (async ()=>{
                    let new_version_already_installed=await has_installed_version(sw_version.cache_name); 
                    if(new_version_already_installed)
                    {
                        set_settings_cache_value("active_version",sw_version.cache_name);
                        window.location.reload();
                    }
                    else
                    {
                        execute_update();
                    }
                })();
            }
        }
    }

    request_sw_version = function () {
        navigator.serviceWorker.ready.then((registration: any) => {
            if (registration.active) {
                registration.active.postMessage('version');
            }
        });
    }

    check_for_newer_version = async function () {
        let btn = document.getElementById('check_newer_version') as HTMLButtonElement | null;
        if (btn) {
            btn.disabled = true;
            btn.textContent = 'Checking…';
        }
        try {
            await mark_update_checked_now();
            await fetch_release_json(true);
            let network_sw = await fetch_sw_network_version();

            let registration = await navigator.serviceWorker.getRegistration();
            if (registration) {
                try { await registration.update(); } catch (e: any) { console.error(e); }
                let worker = registration.waiting || registration.installing || registration.active;
                if (worker) worker.postMessage('version');
            }

            // If the network SW advertises a newer label than the active install, surface it
            // even before the controlling worker swaps (skipWaiting without claim).
            if (network_sw && current_version) {
                let active_label = format_ui_display_label(String(current_version).split('@')[1] || '');
                let net_label = network_sw.label;
                if (net_label && net_label !== active_label) {
                    // Mirror SW: ui_version = label + pathname(/sw.js).replace first "/" with "_".
                    let sw_path = new URL('sw.js', window.location.href).pathname;
                    let root = sw_path.replace(/\/sw\.js$/i, '');
                    let path_suffix = root.replace('/', '_');
                    let ui_full = String(network_sw.ui) + path_suffix;
                    let core = (typeof sw_version !== 'undefined' && sw_version && sw_version.core)
                        || (typeof wasm_get_core_version === 'function' ? wasm_get_core_version() : '5.1.3');
                    let synthetic = {
                        core: core,
                        ui: ui_full,
                        cache_name: `${core}@${ui_full}`,
                        released_at: network_sw.released_at,
                        notes: network_sw.notes,
                    };
                    // Prefer release.json when it matches the network stamp.
                    if (network_release_meta && network_release_meta.ui_version === net_label) {
                        synthetic.released_at = network_release_meta.released_at || synthetic.released_at;
                        synthetic.notes = network_release_meta.notes || synthetic.notes;
                    }
                    let already = await has_installed_version(synthetic.cache_name);
                    set_active_version_desc(current_ui, 'older');
                    set_new_version_row(true, already, synthetic);
                    set_check_version_row(false);
                    set_updates_nav_badge(true);
                    sw_version = synthetic;
                    return;
                }
            }

            // Same network stamp — refresh UI from the controlling worker message path.
            request_sw_version();
            await update_last_checked_desc();
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.textContent = 'Check';
            }
        }
    }

    bind_check_newer_version = function () {
        let btn = document.getElementById('check_newer_version');
        if (!btn) return;
        btn.onclick = function(ev: any){
            ev.preventDefault();
            check_for_newer_version();
        };
    }

    try{
        bind_check_newer_version();
        update_last_checked_desc();
        fetch_release_json(false);

        //when the serviceworker talks with us ...  
        navigator.serviceWorker.addEventListener("message", async (evt: any) => {
            await apply_sw_version_message(evt.data);
        });


        // ask service worker to send us a version message
        // wait until it is active
        request_sw_version();


        wasm_get_core_version = () => {
            try{
                let get_core_version = Module.cwrap('wasm_get_core_version', 'string');
                return get_core_version();
            }
            catch (e: any){
                return e.message; 
            }
        }

        //in the meantime until message from service worker has not yet arrived show this
        let init_version_display= async ()=>{
            await get_current_ui_version();
            try {
                wasm_get_core_version = Module.cwrap('wasm_get_core_version', 'string');
            } catch (e: any) {}
            let desc = document.getElementById('active_version_desc');
            if (desc) {
                let label = format_ui_display_label(current_ui);
                desc.textContent = `${label} — waiting for the service worker…`;
            }
            set_check_version_row(true);
            await update_last_checked_desc();
        };
        init_version_display();
    } catch (e: any)
    {
        console.error(e.message);
    }
}


//when wasm Module is already defined...
(async ()=>
{
    while(typeof(Module) === 'undefined')
    {
        const sleep = (milliseconds: any) => new Promise((resolve: any) => setTimeout(resolve, milliseconds));
        await sleep(1000);
    }
    register_updater();
})();
