// @ts-nocheck
/** Classic host script — migrate off @ts-nocheck incrementally. */
var snapshot_compat_version ="5.1.3"; //minimum requirement for snapshot version to be compatible
var current_browser_datasource='snapshots';
var current_browser_command=null;

var latest_load_query_context=0;

function close_state_browser()
{
    $('#navbar').collapse('hide');
    document.body.classList.remove('menu-panel-open');
    if(is_running())
    {
        try{wasm_run();} catch (e: any) {}
    }
}

function run_media_link(app_title: any, id: any, link: any)
{
    var download_url = link.replace('http://', 'https://');
    fetch(download_url).then( async (response: any) => {
        file_slot_file_name = decodeURIComponent(response.url.match(".*/(.*)$")[1]);
        file_slot_file = new Uint8Array( await response.arrayBuffer());
        $("#button_eject_zip").click();
        if(app_title == "call_parameter" && id == 0)
        {
            configure_file_dialog(reset=false);
        }
        else
        {
            configure_file_dialog(reset=true);
        }
    });
}

function setup_browser_interface()
{
}

function format_media_row_desc(item: any)
{
    var used = format_snapshot_taken_at(item && item.lastUsed);
    var added = format_snapshot_taken_at(item && item.uploaded);
    var parts: string[] = [];
    if(used) parts.push('Used ' + used);
    if(added) parts.push('Added ' + added);
    return parts.join(' · ');
}

function media_file_ext(name: any)
{
    var m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    return m ? m[1] : '';
}

function media_drive9_available()
{
    try {
        return wasm_get_config('DRIVE_CONNECT', 8) == 1
            && wasm_get_config('DRIVE_CONNECT', 9) == 1;
    } catch (e: any) {
        try {
            return Number(load_setting('floppy_drive_count', '1')) === 2;
        } catch (e2: any) {
            return false;
        }
    }
}

/** Type-specific middle actions for the Recent files More menu. */
function media_middle_menu_items(name: any)
{
    var ext = media_file_ext(name);
    var items: { action: string, label: string }[] = [];
    if(ext === 'g64' || ext === 'd64')
    {
        items.push({ action: 'insert-disk-8', label: 'Insert in disk drive 8' });
        if(media_drive9_available())
        {
            items.push({ action: 'insert-disk-9', label: 'Insert in disk drive 9' });
        }
    }
    else if(ext === 't64' || ext === 'tap')
    {
        items.push({ action: 'insert-tape', label: 'Insert in tape drive' });
    }
    else if(ext === 'crt')
    {
        items.push({ action: 'insert-cart', label: 'Insert cartridge' });
    }
    return items;
}

async function prepare_media_file_slot(the_id: any, mark_run: any)
{
    var touched: any = await touch_media_file(the_id, !!mark_run);
    var record: any = touched || await get_media_file_per_id(the_id);
    if(!record || !record.data)
    {
        throw new Error('media file missing id=' + the_id);
    }
    var bytes = record.data instanceof Uint8Array
        ? record.data
        : new Uint8Array(record.data);
    file_slot_file_name = record.name;
    file_slot_file = bytes;
    pending_media_file_id = record.id;
    return record;
}

async function load_media_file_by_id(the_id: any)
{
    try {
        await prepare_media_file_slot(the_id, true);
        // Same as Media → Run file: skip options dialog; force reset+load+run; close settings.
        run_file_without_options_dialog();
        try { $('#navbar').collapse('hide'); } catch (e: any) {}
        // Refresh list so last-used order updates without a wait flash.
        load_media_library(true);
    } catch (e: any) {
        console.error(e);
        alert(e && e.message ? e.message : String(e));
    }
}

/** Mount/insert only — no reset, LOAD, or RUN. drive 8/9 for disks; 0 for tape/cart. */
async function insert_media_file_by_id(the_id: any, drive: any)
{
    try {
        await prepare_media_file_slot(the_id, false);
        force_run_file_autos = false;
        $('#auto_reset').prop('checked', false);
        $('#auto_load').prop('checked', false);
        $('#auto_run').prop('checked', false);
        $('#auto_press_play').prop('checked', false);
        $('#div_zip_content').hide();
        $('#button_eject_zip').hide();
        insert_file(drive);
        try { $('#navbar').collapse('hide'); } catch (e: any) {}
        load_media_library(true);
    } catch (e: any) {
        console.error(e);
        alert(e && e.message ? e.message : String(e));
    }
}

async function download_media_file_by_id(the_id: any)
{
    try {
        var record: any = await get_media_file_per_id(the_id);
        if(!record || !record.data)
        {
            console.error('media file missing id=' + the_id);
            return;
        }
        var bytes = record.data instanceof Uint8Array
            ? record.data
            : new Uint8Array(record.data);
        download_media_bytes(record.name, bytes);
    } catch (e: any) {
        console.error(e);
        alert(e && e.message ? e.message : String(e));
    }
}

function recent_files_group_el()
{
    var container = document.getElementById('container_media_files');
    return container ? container.closest('.sd-group') as HTMLElement | null : null;
}

function set_recent_files_group_visible(visible: any)
{
    var group = recent_files_group_el();
    if(!group) return;
    if(visible) group.removeAttribute('hidden');
    else group.setAttribute('hidden', '');
}

/** Drop empty Search result groups left after a media/snap delete. */
function prune_empty_search_groups()
{
    var host = document.getElementById('sd_search_results');
    if(!host) return;
    host.querySelectorAll(':scope > .sd-group').forEach(function(group: any){
        if(!group.querySelector('.sd-row, .sd-media-row, .sd-snap-row'))
        {
            group.remove();
        }
    });
    if(!host.querySelector('.sd-group') && !host.querySelector('.sd-search-empty'))
    {
        // Leave blank; next keystroke re-renders. Avoid empty-state gibberish.
        host.innerHTML = '';
    }
}

async function delete_media_row_by_id(the_id: any)
{
    try {
        await delete_media_file_per_id(the_id);
        document.querySelectorAll('.sd-media-row[data-media-id="' + the_id + '"]').forEach(function(el: any){
            el.remove();
        });
        var container = document.getElementById('container_media_files');
        var remaining = container
            ? container.querySelectorAll('.sd-media-row').length
            : 0;
        set_recent_files_group_visible(remaining > 0);
        prune_empty_search_groups();
        hide_all_tooltips();
    } catch (e: any) {
        console.error(e);
    }
}

var sd_row_more_icon_svg =
    '<svg style="width:1.15em;height:1.15em" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d="M9.5 13a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zm0-5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zm0-5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z"/></svg>';

/** Stable DOM id stem; id_ns avoids collisions when the same item is also in Search. */
function sd_row_id_stem(base: any, id: any, id_ns: any)
{
    var ns = id_ns ? String(id_ns) + '_' : '';
    return String(base) + ns + String(id);
}

function media_item_identity_key(name: any)
{
    var raw = String(name || '');
    try {
        if(typeof running_identity_key === 'function')
            return running_identity_key(raw);
    } catch (e: any) {}
    return raw.trim().toLowerCase();
}

function snapshot_matches_media_item(snap: any, item: any)
{
    var key = media_item_identity_key(item && item.name);
    if(!snap || !key)
        return false;
    var keys: string[] = [];
    var add = function(raw: any) {
        var next = media_item_identity_key(raw);
        if(next && keys.indexOf(next) < 0)
            keys.push(next);
    };
    add(snap.title);
    var media = snap.media_names;
    if(media && typeof media === 'object')
    {
        if(Array.isArray(media))
        {
            for(var i=0; i<media.length; i++)
                add(media[i]);
        }
        else
        {
            for(var name of Object.keys(media))
                add(media[name]);
        }
    }
    return keys.indexOf(key) >= 0;
}

function media_screenshot_usable(screenshot: any)
{
    var shot = screenshot ? String(screenshot) : '';
    if(!shot)
        return '';
    try {
        if(typeof screenshot_is_blank === 'function' && screenshot_is_blank(shot))
            return '';
    } catch (e: any) {}
    return shot;
}

function media_record_screenshot(record: any)
{
    if(!record)
        return '';
    var screenshot = media_screenshot_usable(record.screenshot);
    if(screenshot)
        return screenshot;
    var data = record.data;
    try {
        if(data && typeof screenshot_png_from_snapshot === 'function')
        {
            var bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
            screenshot = media_screenshot_usable(screenshot_png_from_snapshot(bytes));
        }
    } catch (e: any) {}
    return screenshot || '';
}

function media_run_matches_item(record: any, item: any)
{
    var key = media_item_identity_key(item && item.name);
    if(!record || !key)
        return false;
    try {
        if(typeof record_matches_running_game === 'function')
            return record_matches_running_game(record, key);
    } catch (e: any) {}
    return media_item_identity_key(record.medium_name) === key
        || media_item_identity_key(record.app_title) === key;
}

/** Newest usable screenshot for a library file: user snapshots, last run, hidden resume. */
async function last_screenshot_for_media_item(item: any)
{
    var best_created = -1;
    var best_shot = '';
    var consider = function(created: any, screenshot: any) {
        var when = Number(created || 0);
        var shot = String(screenshot || '');
        if(!shot)
            return;
        if(when >= best_created)
        {
            best_created = when;
            best_shot = shot;
        }
    };
    try {
        if(typeof list_all_snapshots === 'function')
        {
            var snaps: any[] = await list_all_snapshots();
            for(var s=0; s<snaps.length; s++)
            {
                if(!snapshot_matches_media_item(snaps[s], item))
                    continue;
                consider(snaps[s] && snaps[s].created, media_record_screenshot(snaps[s]));
            }
        }
    } catch (e: any) {
        console.error(e);
    }
    try {
        if(typeof list_medium_runs === 'function')
        {
            var runs: any[] = await list_medium_runs();
            for(var r=0; r<runs.length; r++)
            {
                if(!media_run_matches_item(runs[r], item))
                    continue;
                consider(runs[r] && runs[r].created, media_record_screenshot(runs[r]));
            }
        }
    } catch (e: any) {
        console.error(e);
    }
    try {
        if(typeof load_system_resume === 'function')
        {
            var system: any = await load_system_resume();
            if(system && media_run_matches_item(system, item))
                consider(system.created, media_record_screenshot(system));
        }
    } catch (e: any) {
        console.error(e);
    }
    return best_shot;
}

async function fill_media_tile_screenshot(item: any, id_ns: any = '')
{
    var stem = sd_row_id_stem('media_', item.id, id_ns);
    var img = document.getElementById('shot_' + stem) as HTMLImageElement | null;
    if(!img)
        return;
    var shot = '';
    try {
        shot = await last_screenshot_for_media_item(item);
    } catch (e: any) {
        console.error(e);
    }
    if(!img.isConnected)
        return;
    if(shot)
    {
        img.src = shot;
        img.removeAttribute('hidden');
        img.parentElement && img.parentElement.classList.remove('sd-media-tile-shot-empty');
    }
    else
    {
        img.removeAttribute('src');
        img.setAttribute('hidden', '');
        img.parentElement && img.parentElement.classList.add('sd-media-tile-shot-empty');
    }
}

function media_tile_display_name(item: any)
{
    var raw = String(item && item.name || 'File');
    try {
        if(typeof display_running_medium_name === 'function')
        {
            var nice = display_running_medium_name(raw);
            if(nice)
                return nice;
        }
    } catch (e: any) {}
    return raw;
}

function open_media_tile_page(item: any)
{
    try {
        if(typeof open_library_item_page_for_media === 'function')
            open_library_item_page_for_media(item);
    } catch (e: any) {
        console.error(e);
    }
}

/** HTML for one Recent-files tile. File actions live on the library item page. */
function render_media_row_html(item: any, id_ns: any = '')
{
    var stem = sd_row_id_stem('media_', item.id, id_ns);
    var label = media_tile_display_name(item);
    var safe_label = $('<span>').text(label).html();
    var desc = format_media_row_desc(item);
    var safe_desc = $('<span>').text(desc).html();
    // Keep return + template on one statement — bare `return\n` ASI yields undefined.
    return (
        `<div id="card_${stem}" class="sd-media-tile sd-media-row" data-media-id="${item.id}" role="button" tabindex="0" aria-label="${safe_label}">`
        +`<div class="sd-media-tile-shot sd-media-tile-shot-empty">`
            +`<img id="shot_${stem}" class="sd-media-tile-screenshot" alt="" hidden>`
        +`</div>`
        +`<div class="sd-media-tile-body">`
            +`<div id="title_${stem}" class="sd-media-tile-title">${safe_label}</div>`
            +(desc ? `<div class="sd-row-desc">${safe_desc}</div>` : '')
        +`</div>`
        +`</div>`
    );
}

/** Bind tile click and fill the last screenshot on a media tile already in the DOM. */
function bind_media_row(item: any, id_ns: any = '')
{
    var stem = sd_row_id_stem('media_', item.id, id_ns);
    var card = document.getElementById('card_' + stem);
    if(card)
    {
        card.onclick = function(ev: any){
            ev.preventDefault();
            open_media_tile_page(item);
        };
        card.onkeydown = function(ev: any){
            if(ev.key !== 'Enter' && ev.key !== ' ')
                return;
            ev.preventDefault();
            open_media_tile_page(item);
        };
    }
    void fill_media_tile_screenshot(item, id_ns);
}

var latest_media_load_context = 0;

async function load_media_library(_silent: any = true)
{
    var container = document.getElementById('container_media_files');
    if(!container) return;

    latest_media_load_context++;
    var ctx = latest_media_load_context;

    var rows: any[] = [];
    try {
        rows = await list_media_files();
    } catch (e: any) {
        console.error(e);
        rows = [];
    }
    if(ctx !== latest_media_load_context) return;

    if(!rows.length)
    {
        container.innerHTML = '';
        set_recent_files_group_visible(false);
        return;
    }

    var html = '';
    for(var i=0; i<rows.length; i++)
    {
        html += render_media_row_html(rows[i]);
    }
    container.innerHTML = html;
    set_recent_files_group_visible(true);

    for(var j=0; j<rows.length; j++)
    {
        bind_media_row(rows[j]);
    }
}


async function load_browser(datasource_name: any, command: any="feeds", silent: any=false)
{
    hide_all_tooltips();
    var collector_in_duty=get_data_collector(datasource_name);    
    await collector_in_duty.wait_until_finish();

    current_browser_datasource=datasource_name;
    current_browser_command = command;

    internal_usersnapshots_enabled=false;

    if(is_running())
    {
        wasm_halt();
    }

  //  wasm_suspend_auto_snapshots();

    //-- build snapshot feed
    var collector=get_data_collector(datasource_name);

    if(collector.needs_reload() == false && command=="feeds")
    {
        return;
    }

    //empty all feeds
    latest_load_query_context++;
    //console.log(`empty grid container ctx=#${latest_load_query_context}`);
    $('#container_snapshots').empty();

    /** Render a flat list of {app_title, item} already sorted newest-first. */
    var render_sorted_entries = function(ctx: any, entries: any) {
        if(latest_load_query_context != ctx || !entries || entries.length === 0)
        {
            return;
        }
        var the_grid ="";
        for(var z=0; z<entries.length; z++)
        {
            the_grid += render_snapshot_row_html(entries[z].app_title, entries[z].item, collector);
        }
        $('#container_snapshots').append(the_grid);
        for(var z=0; z<entries.length; z++)
        {
            bind_snapshot_row(entries[z].app_title, entries[z].item, collector);
        }
    }

    //start the loading process
    await collector.load(render_sorted_entries, silent);
}

/** HTML for one Snapshots row (thumb + More menu). */
function render_snapshot_row_html(app_title: any, item: any, collector: any = null, id_ns: any = '')
{
    collector = collector || get_data_collector('snapshots');
    var stem = sd_row_id_stem('snap_', item.id, id_ns);
    var label = app_title === 'auto_save'
        ? 'Auto snapshot'
        : (item.title || item.name || app_title || 'Snapshot');
    var taken_at = format_snapshot_taken_at(item.created);
    var safe_label = $('<span>').text(label).html();
    var safe_desc = $('<span>').text(taken_at).html();
    var menu_items =
        `<a class="dropdown-item" href="#" data-snap-action="run">Run</a>`;
    if(collector.can_export(app_title, item.id))
    {
        menu_items +=
            `<a class="dropdown-item" href="#" data-snap-action="download">Download</a>`;
    }
    if(collector.can_delete(app_title, item.id))
    {
        menu_items +=
            `<a class="dropdown-item" href="#" data-snap-action="delete">Delete</a>`;
    }
    var the_html =
    `<div id="card_${stem}" class="sd-row sd-snap-row" data-snap-app="${$('<span>').text(app_title).html()}" data-snap-id="${item.id}">`
        +`<div class="sd-snap-thumb-wrap">`
            +`<img id="img_${stem}" class="sd-snap-thumb" alt="" width="96" height="68"/>`
        +`</div>`
        +`<div class="sd-row-text">`
            +`<div class="sd-row-label">${safe_label}</div>`
            +(taken_at ? `<div class="sd-row-desc">${safe_desc}</div>` : '')
        +`</div>`
        +`<div class="sd-row-control sd-snap-control">`
            +`<div class="sd-snap-actions">`
                +`<div class="dropdown">`
                    +`<button id="more_${stem}" type="button" class="btn btn-sm icon sd-icon-btn sd-dropdown dropdown-toggle sd-snap-action sd-snap-more" data-toggle="dropdown" data-display="static" aria-haspopup="true" aria-expanded="false" aria-label="More">${sd_row_more_icon_svg}</button>`
                    +`<div class="dropdown-menu dropdown-menu-right" aria-labelledby="more_${stem}">`
                        + menu_items
                    +`</div>`
                +`</div>`;
    if(collector.can_like(app_title, item))
    {
        var like_icon = collector.is_like(app_title, item) ? like_icon_filled : like_icon_empty;
        the_html += '<button id="like_'+stem+'" type="button" class="btn btn-sm icon sd-icon-btn sd-snap-action sd-snap-like" aria-label="Like snapshot">'+like_icon+'</button>';
    }
    the_html +=
            `</div>`
        +`</div>`
    +`</div>`;
    return the_html;
}

/** Bind menu/thumb handlers for one already-appended snapshot row. */
function bind_snapshot_row(app_title: any, snap_item: any, collector: any = null, id_ns: any = '')
{
    collector = collector || get_data_collector('snapshots');
    var stem = sd_row_id_stem('snap_', snap_item.id, id_ns);
    var canvas = document.getElementById('img_' + stem);
    var more_btn = document.getElementById('more_' + stem);
    var like_btn = document.getElementById('like_' + stem);
    var menu = more_btn && more_btn.parentElement
        ? more_btn.parentElement.querySelector('.dropdown-menu')
        : null;

    var load_snap = function(id: any) {
        collector.show_detail(app_title, id);
    };

    var download_snap = function(id: any) {
        get_snapshot_per_id(id,
            function (snapshot: any) {
                let blob_data = new Blob([snapshot.data], {type: 'application/octet-binary'});
                const url = window.URL.createObjectURL(blob_data);
                const a = document.createElement('a');
                a.style.display = 'none';
                a.href = url;

                let app_name = snapshot.title;
                let extension_pos = app_name.indexOf(".");
                if(extension_pos >=0)
                {
                    app_name = app_name.substring(0,extension_pos);
                }
                a.download = app_name+'_snap'+snapshot.id+'.vc64';
                document.body.appendChild(a);
                a.click();
                window.URL.revokeObjectURL(url);
            }
        );
    };

    var delete_snap = function(id: any) {
        delete_snapshot_per_id(id);
        document.querySelectorAll('.sd-snap-row[data-snap-id="' + id + '"]').forEach(function(el: any){
            el.remove();
        });
        hide_all_tooltips();
    };

    if(menu)
    {
        menu.querySelectorAll('a.dropdown-item[data-snap-action]').forEach(function(link: any){
            link.onclick = function(ev: any){
                ev.preventDefault();
                ev.stopPropagation();
                var action = link.getAttribute('data-snap-action');
                try { hide_open_sd_dropdowns(); } catch (e: any) {}
                if(action === 'run')
                {
                    load_snap(snap_item.id);
                }
                else if(action === 'download')
                {
                    download_snap(snap_item.id);
                }
                else if(action === 'delete')
                {
                    delete_snap(snap_item.id);
                }
            };
        });
    }

    if(like_btn != null)
    {
        like_btn.onclick = function(ev: any) {
            ev.stopPropagation();
            var like_val = collector.set_like(app_title, snap_item.id);
            $(this).html(like_val ? like_icon_filled : like_icon_empty);
        };
    }

    if(canvas)
    {
        collector.draw_item_into_img(app_title, canvas, snap_item);
    }
}




var collectors = {
    snapshots: {
        total_count: 0,
        set_busy: function (busy_value: any, show_wait: any = true) 
        { 
            console.log("snapshot.busy="+busy_value);
            this.busy = busy_value;

            if(busy_value && show_wait)
            {
                $('#alert_wait').show();
            }
            else if(!busy_value)
            {
                $('#alert_wait').hide();
            }
        },
        busy: false,
        wait_until_finish: async function() {
            var i=0;
            console.log(`snapshot.check on busy in waituntil busy=`+this.busy);
            while(this.busy)
            {
                console.log(`snapshots collector is busy since ${i*10}ms`);
                await sleep(100);
                i++;
            }
        },
        needs_reload: () => true,
        load: async function (list_renderer: any, silent: any = false){
            console.log("snapshot load");
            await this.wait_until_finish(); 
            var show_wait = !silent;
            this.set_busy(true, show_wait);
            try
            {
                // Collect every snapshot, then sort by taken-at newest first.
                var entries: any[] = [];
                var auto_save_count=auto_snaps.length;
                for(var z=0; z<auto_save_count; z++)
                {
                    var new_item: any = new Object();
                    new_item.id='a'+z;
                    new_item.internal_id=z;
                    new_item.created=auto_snap_times[z];
                    entries.push({app_title: 'auto_save', item: new_item});
                }
                this.total_count=auto_save_count;

                try {
                    var app_titles: any = await stored_app_titles();
                    for(var t=0; t<app_titles.length;t++)
                    {
                        var app_title=app_titles[t];
                        try {
                            let app_snaps = await get_snapshots_for_app_title(app_title);
                            this.total_count+=app_snaps.length;
                            for(var s=0; s<app_snaps.length; s++)
                            {
                                entries.push({app_title: app_title, item: app_snaps[s]});
                            }
                        } catch (error: any) {
                            console.error(error);
                            alert(error.message);
                        }
                    }
                } catch (e: any) {
                    console.error(`cannot read app titles...${e.message}`);
                }

                entries.sort(function(a: any, b: any){
                    var ta = Number(a.item && a.item.created) || 0;
                    var tb = Number(b.item && b.item.created) || 0;
                    return tb - ta;
                });
                list_renderer(latest_load_query_context, entries);
            }
            catch (e: any)
            {
                console.error(`cannot load snapshots...${e.message}`);
            }
            finally
            {
                this.set_busy(false, show_wait);
            }
        },
        draw_item_into_img: function (app_title: any, teaser_img: any, item: any){
            if(app_title == 'auto_save')
            {
                var id = item.internal_id; 
                var width=384;
                var height=284;
                this.copy_autosnapshot_to_img(auto_snaps[id], teaser_img, width, height);
            }
            else
            {
                var src_data = item.data;
                var version = src_data[4] +'.'+src_data[5]+'.'+src_data[6];
                let get_thumbnail_data = (snapshot_data: any)=>{
                    let version=src_data[4] +'.'+src_data[5];
                    return snapshot_data.subarray(
                        (version >= 5.1 ? 16 : 8), snapshot_data.length); 
                }
                let thumbnail_data=get_thumbnail_data(src_data);
                var width, height;
                if(version.startsWith("3.3"))
                { 
                    width=392;
                    height=268;
                }
                else //v4.0
                {
                    width=thumbnail_data[0] + thumbnail_data[1] * 256; //384;
                    height=thumbnail_data[4] + thumbnail_data[5] * 256; //284;
                }

                // create temporary off-DOM canvas to convert raw pixel data to an image data URL
                var tmp = document.createElement('canvas');
                tmp.width = width;
                tmp.height = height;
                var ctx = tmp.getContext("2d");
                if(ctx!=null)
                {
                    var imgData = ctx.createImageData(width,height);
                    var data = imgData.data;
                    var snapshot_data = new Uint8Array(thumbnail_data, 8/* offset .. skipping width, height */, data.length);
                    data.set(snapshot_data.subarray(0,data.length),0);
                    ctx.putImageData(imgData,0,0);
                      
                    if(!version.startsWith(snapshot_compat_version))
                    {
                        ctx.save();
                        ctx.translate(50, 0);
                        ctx.rotate((Math.PI / 180) * 27);
                        ctx.font = '48px serif';
                        ctx.fillStyle = '#DD0000';
                        ctx.fillText('needs V'+version, 20, 60);
                        ctx.restore();
                    }

                    try {
                        teaser_img.src = tmp.toDataURL('image/png');
                        if(!teaser_img.classList.contains('sd-snap-thumb'))
                        {
                            teaser_img.style.width='auto';
                            teaser_img.style.height='auto';
                        }
                    } catch (e: any) {
                        // fallback: leave src empty
                        console.error('toDataURL failed', e);
                    }
                }
            }
            return; 
        },
        show_detail: function (app_title: any, id: any){
            if(app_title == 'auto_save')
            {
                var _id=id.substring(1);
                var snapshot_data =auto_snaps[_id];
                if(is_running())
                {
                    wasm_halt();
                }
                try {
                    if(typeof arm_state_media_names === 'function')
                        arm_state_media_names(auto_snap_media_names[_id]);
                } catch (e: any) {}
                wasm_loadfile(
                            global_apptitle /*snapshot.title*/+".vc64",
                            snapshot_data, 
                            snapshot_data.length);
                close_state_browser();
                if(!is_running())
                {
                    app.button_run_click();
                }            
            }
            else
            {
                get_snapshot_per_id(id,
                    function (snapshot: any) {
                        var version = snapshot.data[4] +'.'+snapshot.data[5]+'.'+snapshot.data[6];
                        if(!version.startsWith(snapshot_compat_version))
                        {
                            alert(`This snapshot was taken with an older emulator version ${version} and cannot be loaded with the current version ${snapshot_compat_version}. You can try switching to an older version in Settings to run it.`);
                            return;
                        }
                        try {
                            if(typeof arm_state_media_names === 'function')
                                arm_state_media_names(snapshot.media_names);
                        } catch (e: any) {}
                        wasm_loadfile(
                            snapshot.title+".vc64",
                            snapshot.data, 
                            snapshot.data.length);
                        close_state_browser();
                        global_apptitle=snapshot.title;
                        get_custom_buttons(global_apptitle, 
                            function(the_buttons: any) {
                                custom_keys = the_buttons;
                                install_custom_keys();
                            }
                        );
                        if(!is_running())
                        {
                            app.button_run_click();
                        }            
                    }
                );
            }
            return; 
        },
        can_delete: function(app_title: any, the_id: any){
            return app_title == 'auto_save' ? false: true;
        },
        can_export: function(app_title: any, the_id: any){
            return app_title == 'auto_save' ? false: true;
        },
        can_like: function(app_title: any, item: any){
            return false;
        },
        //helper method...
        copy_autosnapshot_to_img: function(snapshot_data: any, img: any, width: any, height: any){ 
            var tmp = document.createElement('canvas');
            tmp.width = width;
            tmp.height = height;
            var ctx = tmp.getContext('2d');
            var imgData = ctx.createImageData(width,height);
            var data = imgData.data;
            data.set(snapshot_data.subarray(16+8,data.length),0);
            ctx.putImageData(imgData,0,0);
            try {
                img.src = tmp.toDataURL('image/png');
            } catch (e: any) {
                console.error('toDataURL failed', e);
            }
        }

    }
};
function get_data_collector(collector_name: any)
{
    return collectors[collector_name];
}




function SlowRingBuffer(maxLength: any) {
  this.maxLength = maxLength;
}
SlowRingBuffer.prototype = Object.create(Array.prototype);
SlowRingBuffer.prototype.push = function(element: any) {
  Array.prototype.push.call(this, element);
  while (this.length > this.maxLength) {
    this.shift();
  }
}

var auto_snaps= new SlowRingBuffer(5);
var auto_snap_times= new SlowRingBuffer(5);
var auto_snap_media_names= new SlowRingBuffer(5);
var auto_snap_interval=null;
function set_take_auto_snapshots(on: any) {
    if(on == false && auto_snap_interval != null)
    {
        clearInterval(auto_snap_interval);
        auto_snap_interval=null;
    }
    else if(on && auto_snap_interval == null)
    {
        auto_snap_interval=setInterval(() => {
            if(is_running() && emulator_currently_runs==true)
            {
                wasm_halt();
                var snapshot_json= wasm_take_user_snapshot();
                wasm_run();

                var snap_obj = JSON.parse(snapshot_json);
                var snapshot_buffer = new Uint8Array(Module.HEAPU8.buffer, snap_obj.address, snap_obj.size);
        
                //snapshot_buffer is only a typed array view therefore slice, which creates a new array with byteposition 0 ...
                auto_snaps.push(snapshot_buffer.slice(0,snap_obj.size));
                auto_snap_times.push(Date.now());
                try {
                    auto_snap_media_names.push(
                        typeof collect_device_media_names === 'function'
                            ? collect_device_media_names()
                            : null
                    );
                } catch (e: any) {
                    auto_snap_media_names.push(null);
                }

                console.log(`auto_snaps count = ${auto_snaps.length}`);
            }
        }, 5000);
    }
}

/** Locale-aware friendly taken-at label for snapshot property rows. */
function format_snapshot_taken_at(created: any)
{
    if(created == null || created === '')
    {
        return '';
    }
    var when = created instanceof Date ? created : new Date(created);
    if(Number.isNaN(when.getTime()))
    {
        return '';
    }
    var now = new Date();
    var time = when.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    var startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var startThat = new Date(when.getFullYear(), when.getMonth(), when.getDate()).getTime();
    var dayDiff = Math.round((startToday - startThat) / 86400000);
    if(dayDiff === 0)
    {
        return `Today ${time}`;
    }
    if(dayDiff === 1)
    {
        return `Yesterday ${time}`;
    }
    if(dayDiff > 1 && dayDiff < 7)
    {
        var weekday = when.toLocaleDateString(undefined, { weekday: 'long' });
        return `${weekday} ${time}`;
    }
    return when.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

