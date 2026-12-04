// @ts-nocheck
/** Classic vc64web host script — migrate off @ts-nocheck incrementally. */
function register_updater()
{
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

    format_version_parts = function (core: any, ui: any) {
        return `core ${core} · ui ${ui}`;
    }

    format_cache_version_label = function (cache_name: any) {
        let parts = String(cache_name || '').split('@');
        if (parts.length > 1) return `core ${parts[0]}, ui ${parts[1]}`;
        return String(cache_name || '');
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
        let more_icon = (typeof sd_row_more_icon_svg === 'string' && sd_row_more_icon_svg)
            ? sd_row_more_icon_svg
            : '<svg style="width:1.15em;height:1.15em" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d="M9.5 13a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zm0-5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zm0-5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z"/></svg>';
        let desc = is_active ? '<div class="sd-row-desc">Active</div>' : '';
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

    delete_installed_version = function (cache_name: any) {
        if (!cache_name) return;
        if (typeof sw_version !== 'undefined' && cache_name == sw_version.cache_name)
        {
            set_new_version_row(true, false, sw_version.core, sw_version.ui);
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
                let last = remaining[remaining.length - 1] as HTMLElement;
                let next = last.getAttribute('data-version-cache') || '';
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
            // Refresh Active markers on the remaining rows.
            remaining.forEach(function(el: any){
                let name = el.getAttribute('data-version-cache') || '';
                let text = el.querySelector('.sd-row-text');
                if (!text) return;
                let desc = text.querySelector('.sd-row-desc');
                let is_active = (name === current_version);
                if (is_active) {
                    if (!desc) {
                        desc = document.createElement('div');
                        desc.className = 'sd-row-desc';
                        text.appendChild(desc);
                    }
                    desc.textContent = 'Active';
                } else if (desc) {
                    desc.remove();
                }
            });
        }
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

    set_active_version_desc = function (core: any, ui: any, status_suffix: any) {
        let el = document.getElementById('active_version_desc');
        if (!el) return;
        let text = format_version_parts(core, ui);
        if (status_suffix) text += ` (${status_suffix})`;
        el.textContent = text;
    }

    set_new_version_row = function (visible: any, already_installed: any, core: any, ui: any) {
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
        desc.textContent = format_version_parts(core, ui);
        btn.className = 'sd-btn sd-btn-accent';
        btn.style.display = '';
    }

    try{
        //when the serviceworker talks with us ...  
        navigator.serviceWorker.addEventListener("message", async (evt: any) => {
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

            fill_version_selector(cache_names);

            //2. diese vergleichen mit der des Service workers
            sw_version=evt.data;
            if(sw_version.cache_name != current_version)
            {
                let new_version_already_installed=await has_installed_version(sw_version.cache_name);
                set_active_version_desc(wasm_get_core_version(), current_ui, 'older');
                set_new_version_row(true, new_version_already_installed, sw_version.core, sw_version.ui);
                set_updates_nav_badge(true);
            }
            else
            {
                set_active_version_desc(wasm_get_core_version(), current_ui, 'latest');
                set_new_version_row(false, false, null, null);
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
        });


        // ask service worker to send us a version message
        // wait until it is active
        navigator.serviceWorker.ready
        .then( (registration: any) => {
            if (registration.active) {
                registration.active.postMessage('version');
            }
        });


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
            wasm_get_core_version = Module.cwrap('wasm_get_core_version', 'string');
            set_active_version_desc(wasm_get_core_version(), current_ui, null);
            let desc = document.getElementById('active_version_desc');
            if (desc) {
                desc.textContent = `${format_version_parts(wasm_get_core_version(), current_ui)} — waiting for the service worker…`;
            }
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
