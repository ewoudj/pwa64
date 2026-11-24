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
                nav.setAttribute('title', 'Updates — update available');
            }
        } else {
            badge.hidden = true;
            badge.setAttribute('aria-hidden', 'true');
            if (nav) {
                nav.setAttribute('aria-label', 'Updates');
                nav.setAttribute('title', 'Updates');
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

    get_selected_version = function () {
        let btn = document.getElementById('button_version');
        return btn ? (btn.getAttribute('data-value') || '') : '';
    }

    sync_version_dropdown = function (cache_name: any) {
        let btn = document.getElementById('button_version');
        let menu = document.getElementById('choose_version');
        if (!btn) return;
        let value = cache_name || '';
        let label = 'none';
        if (menu && value) {
            let items = menu.querySelectorAll('a.dropdown-item:not(.sd-dropdown-cancel)');
            for (let i = 0; i < items.length; i++) {
                if ((items[i] as HTMLElement).getAttribute('data-value') === value) {
                    label = items[i].textContent || value;
                    break;
                }
            }
            if (label === 'none' && value) {
                let parts = value.split('@');
                label = parts.length > 1 ? `core ${parts[0]}, ui ${parts[1]}` : value;
            }
        }
        btn.setAttribute('data-value', value);
        btn.textContent = label;
    }

    sync_version_action_buttons = function () {
        let menu = document.getElementById('choose_version');
        let activate = document.getElementById('activate_version') as HTMLButtonElement | null;
        let remove = document.getElementById('remove_version') as HTMLButtonElement | null;
        if (!menu || !activate || !remove) return;
        let items = menu.querySelectorAll('a.dropdown-item:not(.sd-dropdown-cancel)');
        if (items.length === 0) {
            activate.disabled = true;
            remove.disabled = true;
            return;
        }
        remove.disabled = false;
        activate.disabled = (get_selected_version() == current_version);
    }

    fill_version_selector = function (cache_names: any) {
        let menu = document.getElementById('choose_version');
        if (!menu) return;
        menu.innerHTML = '';
        let first: string | null = null;
        let selected: string | null = null;
        for (c_name of cache_names)
        {
            let name_parts=c_name.split('@');
            let core_name= name_parts[0];
            let ui_name= name_parts[1];
            if(!c_name.includes('@')) continue;
            if(!(
                location.pathname.startsWith("/uat") ?
                    ui_name.endsWith("uat")
                :
                    !ui_name.endsWith("uat")
            )) continue;

            let item = document.createElement('a');
            item.className = 'dropdown-item';
            item.href = '#';
            item.setAttribute('data-value', c_name);
            item.textContent = `core ${core_name}, ui ${ui_name}`;
            let host = (typeof sd_dropdown_items_host === 'function')
                ? sd_dropdown_items_host(menu)
                : menu;
            host.appendChild(item);
            if (first == null) first = c_name;
            if (c_name == current_version) selected = c_name;
        }
        sync_version_dropdown(selected || first || '');
        sync_version_action_buttons();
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

            let menu = document.getElementById('choose_version');
            if (menu) {
                menu.onclick = function(e: any) {
                    let item = (e.target as HTMLElement).closest('a.dropdown-item') as HTMLElement | null;
                    if (!item || !menu.contains(item) || item.classList.contains('sd-dropdown-cancel')) return;
                    e.preventDefault();
                    sync_version_dropdown(item.getAttribute('data-value'));
                    sync_version_action_buttons();
                    if (typeof steamos_settings_focus === 'function') steamos_settings_focus();
                }
            }
            let remove_btn = document.getElementById('remove_version');
            if (remove_btn) {
                remove_btn.onclick = function() {
                    let cache_name = get_selected_version();
                    if (!cache_name) return;
                    let choose = document.getElementById('choose_version');
                    if (!choose) return;
                    if(cache_name == sw_version.cache_name)
                    {
                        set_new_version_row(true, false, sw_version.core, sw_version.ui);
                        set_updates_nav_badge(true);
                    }
                    caches.delete(cache_name);
                    let removed = choose.querySelector(`a.dropdown-item[data-value="${CSS.escape(cache_name)}"]`);
                    if (removed) removed.remove();
                    let remaining = choose.querySelectorAll('a.dropdown-item:not(.sd-dropdown-cancel)');
                    if(current_version == cache_name)
                    {//when removing the current active version, activate another installed version
                        if(remaining.length>0)
                        {
                            let last = remaining[remaining.length-1] as HTMLElement;
                            let next = last.getAttribute('data-value') || '';
                            set_settings_cache_value("active_version", next);
                            sync_version_dropdown(next);
                        }
                        else
                        {
                            set_settings_cache_value("active_version",sw_version.cache_name);
                            sync_version_dropdown('');
                        }
                    }
                    else if (get_selected_version() == cache_name || get_selected_version() === '')
                    {
                        if (remaining.length > 0) {
                            let last = remaining[remaining.length-1] as HTMLElement;
                            sync_version_dropdown(last.getAttribute('data-value') || '');
                        } else {
                            sync_version_dropdown('');
                        }
                    }
                    sync_version_action_buttons();
                    show_browser_storage_info();
                }
            }
            let activate_btn = document.getElementById('activate_version');
            if (activate_btn) {
                activate_btn.onclick = function() {
                    let cache_name = get_selected_version();
                    if (!cache_name) return;
                    set_settings_cache_value("active_version",cache_name);
                    window.location.reload();
                }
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
                desc.textContent = `${format_version_parts(wasm_get_core_version(), current_ui)} — waiting for service worker…`;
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
