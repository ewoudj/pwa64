// @ts-nocheck
/** Classic vc64web host script — migrate off @ts-nocheck incrementally. */
var vc64web_version ="5.1.3"; //minimum requirement for snapshot version to be compatible
var current_browser_datasource='snapshots';
var current_browser_command=null;

var search_term='';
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
    var search_el = document.getElementById('search') as HTMLInputElement | null;
    var search_symbol = document.getElementById('search_symbol');
    var search_clear = document.getElementById('search_clear') as HTMLButtonElement | null;
    if(search_el && search_symbol)
    {
        var sync_search_clear = function(){
            if(!search_clear) return;
            var has_text = (search_el.value || '').length > 0;
            if(has_text) search_clear.removeAttribute('hidden');
            else search_clear.setAttribute('hidden', '');
        };

        var search_func= async function(){
            search_term = String($('#search').val() || '');
            sync_search_clear();
            // Live filter stays silent — no wait/busy popup while typing.
            load_browser('snapshots', search_term.length>0 ? 'search':'feeds', true);
        }
        // Live filter while typing — not only on change/submit.
        search_el.addEventListener('input', search_func);
        search_el.onchange = search_func;
        search_symbol.onclick = search_func;
        if(search_clear)
        {
            search_clear.onclick = function(){
                search_el.value = '';
                search_term = '';
                sync_search_clear();
                load_browser('snapshots', 'feeds', true);
                search_el.focus();
            };
        }
        sync_search_clear();
    }

    setup_media_library_interface();
}

var media_search_term = '';
var latest_media_load_context = 0;

function setup_media_library_interface()
{
    var search_el = document.getElementById('media_search') as HTMLInputElement | null;
    var search_symbol = document.getElementById('media_search_symbol');
    var search_clear = document.getElementById('media_search_clear') as HTMLButtonElement | null;
    var more_btn = document.getElementById('button_system_media_more');
    if(more_btn)
    {
        more_btn.addEventListener('click', function(){
            try { steamos_show_section('media'); } catch (e: any) { console.error(e); }
        });
    }
    if(!search_el) return;

    var sync_search_clear = function(){
        if(!search_clear) return;
        var has_text = (search_el.value || '').length > 0;
        if(has_text) search_clear.removeAttribute('hidden');
        else search_clear.setAttribute('hidden', '');
    };

    var search_func = function(){
        media_search_term = String(search_el.value || '');
        sync_search_clear();
        // Live filter — no wait flash while typing.
        load_media_library(true);
    };

    search_el.addEventListener('input', search_func);
    search_el.onchange = search_func;
    if(search_symbol)
    {
        search_symbol.onclick = search_func;
    }
    if(search_clear)
    {
        search_clear.onclick = function(){
            search_el.value = '';
            media_search_term = '';
            sync_search_clear();
            load_media_library(true);
            search_el.focus();
        };
    }
    sync_search_clear();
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

function format_media_run_row_desc(item: any)
{
    var ran = format_snapshot_taken_at(item && item.lastRun);
    var used = format_snapshot_taken_at(item && item.lastUsed);
    var parts: string[] = [];
    if(ran) parts.push('Ran ' + ran);
    else if(used) parts.push('Used ' + used);
    return parts.join(' · ');
}

async function load_media_file_by_id(the_id: any)
{
    try {
        var touched: any = await touch_media_file(the_id, true);
        var record: any = touched || await get_media_file_per_id(the_id);
        if(!record || !record.data)
        {
            console.error('media file missing id=' + the_id);
            return;
        }
        var bytes = record.data instanceof Uint8Array
            ? record.data
            : new Uint8Array(record.data);
        file_slot_file_name = record.name;
        file_slot_file = bytes;
        // .prg: same as System → Run file (inject+RUN, no disk LOAD). Other types keep dialog/options.
        if(file_slot_file_name && file_slot_file_name.match(/[.]prg$/i))
        {
            run_file_without_options_dialog();
        }
        else
        {
            configure_file_dialog();
        }
        // Refresh lists so last-used / last-run order updates without a wait flash.
        load_media_library(true);
        try { load_system_recent_media(true); } catch (e: any) { console.error(e); }
    } catch (e: any) {
        console.error(e);
        alert(e && e.message ? e.message : String(e));
    }
}

var latest_system_recent_media_context = 0;

async function load_system_recent_media(_silent: any = true)
{
    var container = document.getElementById('container_system_recent_media');
    if(!container) return;

    latest_system_recent_media_context++;
    var ctx = latest_system_recent_media_context;

    var rows: any[] = [];
    try {
        rows = await list_recently_run_media_files(5);
    } catch (e: any) {
        console.error(e);
        rows = [];
    }
    if(ctx !== latest_system_recent_media_context) return;

    var play_icon = '<svg style="width:1.15em;height:1.15em" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d="M11.596 8.697l-6.363 3.692c-.54.313-1.233-.066-1.233-.697V4.308c0-.63.692-1.01 1.233-.696l6.363 3.692a.802.802 0 0 1 0 1.393z"/></svg>';
    var html = '';
    for(var i=0; i<rows.length; i++)
    {
        var item = rows[i];
        var safe_label = $('<span>').text(item.name || 'File').html();
        var desc = format_media_run_row_desc(item);
        var safe_desc = $('<span>').text(desc).html();
        html +=
            `<div id="card_system_media_${item.id}" class="sd-row sd-media-row" data-media-id="${item.id}">`
            +`<div class="sd-row-text">`
                +`<div class="sd-row-label">${safe_label}</div>`
                +(desc ? `<div class="sd-row-desc">${safe_desc}</div>` : '')
            +`</div>`
            +`<div class="sd-row-control sd-media-control">`
                +`<div class="sd-media-actions">`
                    +`<button id="play_system_media_${item.id}" type="button" class="btn btn-sm icon sd-icon-btn sd-media-action sd-media-play" aria-label="Load file" title="Load">${play_icon}</button>`
                +`</div>`
            +`</div>`
            +`</div>`;
    }
    container.innerHTML = html;

    for(var j=0; j<rows.length; j++)
    {
        (function(media_item: any){
            var play_btn = document.getElementById('play_system_media_' + media_item.id);
            if(play_btn)
            {
                play_btn.onclick = function(ev: any){
                    ev.stopPropagation();
                    load_media_file_by_id(media_item.id);
                };
            }
        })(rows[j]);
    }
}

async function load_media_library(_silent: any = true)
{
    var container = document.getElementById('container_media_files');
    if(!container) return;

    latest_media_load_context++;
    var ctx = latest_media_load_context;
    var term = (media_search_term || '').toLowerCase();

    var rows: any[] = [];
    try {
        rows = await list_media_files();
    } catch (e: any) {
        console.error(e);
        rows = [];
    }
    if(ctx !== latest_media_load_context) return;

    if(term)
    {
        rows = rows.filter(function(item: any){
            return String(item && item.name || '').toLowerCase().indexOf(term) >= 0;
        });
    }

    var trash_icon = '<svg style="width:1.15em;height:1.15em" aria-hidden="true"><use xlink:href="img/sprites.svg#trash"/></svg>';
    var play_icon = '<svg style="width:1.15em;height:1.15em" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d="M11.596 8.697l-6.363 3.692c-.54.313-1.233-.066-1.233-.697V4.308c0-.63.692-1.01 1.233-.696l6.363 3.692a.802.802 0 0 1 0 1.393z"/></svg>';
    var html = '';
    for(var i=0; i<rows.length; i++)
    {
        var item = rows[i];
        var safe_label = $('<span>').text(item.name || 'File').html();
        var desc = format_media_row_desc(item);
        var safe_desc = $('<span>').text(desc).html();
        html +=
            `<div id="card_media_${item.id}" class="sd-row sd-media-row" data-media-id="${item.id}">`
            +`<div class="sd-row-text">`
                +`<div class="sd-row-label">${safe_label}</div>`
                +(desc ? `<div class="sd-row-desc">${safe_desc}</div>` : '')
            +`</div>`
            +`<div class="sd-row-control sd-media-control">`
                +`<div class="sd-media-actions">`
                    +`<button id="play_media_${item.id}" type="button" class="btn btn-sm icon sd-icon-btn sd-media-action sd-media-play" aria-label="Load file" title="Load">${play_icon}</button>`
                    +`<button id="delete_media_${item.id}" type="button" class="btn btn-sm icon sd-icon-btn sd-media-action sd-media-delete" aria-label="Delete file" title="Delete">${trash_icon}</button>`
                +`</div>`
            +`</div>`
            +`</div>`;
    }
    container.innerHTML = html;

    for(var j=0; j<rows.length; j++)
    {
        (function(media_item: any){
            var play_btn = document.getElementById('play_media_' + media_item.id);
            var delete_btn = document.getElementById('delete_media_' + media_item.id);
            if(play_btn)
            {
                play_btn.onclick = function(ev: any){
                    ev.stopPropagation();
                    load_media_file_by_id(media_item.id);
                };
            }
            if(delete_btn)
            {
                delete_btn.onclick = async function(ev: any){
                    ev.stopPropagation();
                    try {
                        await delete_media_file_per_id(media_item.id);
                        $('#card_media_' + media_item.id).remove();
                        hide_all_tooltips();
                        try { load_system_recent_media(true); } catch (e2: any) { console.error(e2); }
                    } catch (e: any) {
                        console.error(e);
                    }
                };
            }
        })(rows[j]);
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

    var trash_icon = `
        <svg style="width:1.15em;height:1.15em" aria-hidden="true"><use xlink:href="img/sprites.svg#trash"/></svg>
        `;
    var export_icon = `
        <svg style="width:1.15em;height:1.15em" aria-hidden="true"><use xlink:href="img/sprites.svg#export"/></svg>
        `;

    var render_persistent_snapshot=function(app_title: any, item: any){
        var label = app_title === 'auto_save'
            ? 'Auto snapshot'
            : (item.title || item.name || app_title || 'Snapshot');
        var taken_at = format_snapshot_taken_at(item.created);
        var safe_label = $('<span>').text(label).html();
        var safe_desc = $('<span>').text(taken_at).html();
        var the_html =
        `<div id="card_snap_${item.id}" class="sd-row sd-snap-row" role="button" tabindex="0" data-snap-app="${$('<span>').text(app_title).html()}" data-snap-id="${item.id}">`
            +`<div class="sd-row-text">`
                +`<div class="sd-row-label">${safe_label}</div>`
                +(taken_at ? `<div class="sd-row-desc">${safe_desc}</div>` : '')
            +`</div>`
            +`<div class="sd-row-control sd-snap-control">`
                +`<div class="sd-snap-thumb-wrap">`
                    +`<img id="img_snap_${item.id}" class="sd-snap-thumb" alt="" width="96" height="68"/>`
                +`</div>`
                +`<div class="sd-snap-actions">`;
        if(collector.can_export(app_title, item.id))
        {
            the_html += '<button id="export_snap_'+item.id+'" type="button" class="btn btn-sm icon sd-icon-btn sd-snap-action sd-snap-export" aria-label="Download snapshot" title="Download">'+export_icon+'</button>';
        }
        if(collector.can_delete(app_title, item.id))
        {
            the_html += '<button id="delete_snap_'+item.id+'" type="button" class="btn btn-sm icon sd-icon-btn sd-snap-action sd-snap-delete" aria-label="Delete snapshot" title="Delete">'+trash_icon+'</button>';
        }
        if(collector.can_like(app_title, item))
        {
            var like_icon = collector.is_like(app_title, item) ? like_icon_filled : like_icon_empty;
            the_html += '<button id="like_snap_'+item.id+'" type="button" class="btn btn-sm icon sd-icon-btn sd-snap-action sd-snap-like" aria-label="Like snapshot">'+like_icon+'</button>';
        }
        the_html +=
                `</div>`
            +`</div>`
        +`</div>`;
        return the_html;
    }

    /** Bind click/thumb handlers for one already-appended snapshot row. */
    var bind_snapshot_row = function(app_title: any, snap_item: any) {
        var canvas_id= "img_snap_"+snap_item.id;
        var delete_id= "delete_snap_"+snap_item.id;
        var export_id= "export_snap_"+snap_item.id;
        var like_id= "like_snap_"+snap_item.id;
        var row_el = document.getElementById("card_snap_"+snap_item.id);
        var canvas = document.getElementById(canvas_id);
        var delete_btn = document.getElementById(delete_id);
        var like_btn = document.getElementById(like_id);
        var export_btn = document.getElementById(export_id);

        var load_snap = function(id: any) {
            collector.show_detail(app_title, id);
        };

        if(delete_btn != null)
        {
            delete_btn.onclick = function(ev: any) {
                ev.stopPropagation();
                let id = this.id.match(/delete_snap_(.*)/)[1];
                delete_snapshot_per_id(id);
                $("#card_snap_"+id).remove();
                hide_all_tooltips();
            };
        }
        if(export_btn != null)
        {
            export_btn.onclick = function(ev: any) {
                ev.stopPropagation();
                let id = this.id.match(/export_snap_(.*)/)[1];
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
                hide_all_tooltips();
            };
        }

        if(like_btn != null)
        {
            like_btn.onclick = function(ev: any) {
                ev.stopPropagation();
                let id = this.id.match(/like_snap_(.*)/)[1];
                var like_val = collector.set_like(app_title, id);
                $(this).html(like_val ? like_icon_filled : like_icon_empty);
            };
        }

        if(row_el != null)
        {
            row_el.onclick = function() {
                let id = this.getAttribute('data-snap-id');
                load_snap(id);
            };
            row_el.onkeydown = function(ev: any) {
                if(ev.key === 'Enter' || ev.key === ' ')
                {
                    ev.preventDefault();
                    let id = this.getAttribute('data-snap-id');
                    load_snap(id);
                }
            };
        }
        collector.draw_item_into_img(app_title, canvas, snap_item);
    }

    /** Render a flat list of {app_title, item} already sorted newest-first. */
    var render_sorted_entries = function(ctx: any, entries: any) {
        if(latest_load_query_context != ctx || !entries || entries.length === 0)
        {
            return;
        }
        var the_grid ="";
        for(var z=0; z<entries.length; z++)
        {
            the_grid += render_persistent_snapshot(entries[z].app_title, entries[z].item);
        }
        $('#container_snapshots').append(the_grid);
        for(var z=0; z<entries.length; z++)
        {
            bind_snapshot_row(entries[z].app_title, entries[z].item);
        }
    }

    //start the loading process
    // Search/filter is always silent; panel open can still show wait.
    var quiet = silent || command == "search";
    if(command == "search")
    {
        await collector.search(render_sorted_entries, quiet);
    }
    else
    {
        await collector.load(render_sorted_entries, quiet);
    }
}




var collectors = {
    snapshots: {
        total_count: 0,
        set_busy: function (busy_value: any, show_wait: any = true) 
        { 
            console.log("snapshot.busy="+busy_value);
            this.busy = busy_value;

            // Live search/filter keeps concurrency tracking but never flashes the wait popup.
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
        search: async function (list_renderer: any, silent: any = true){
            console.log("snapshot search");  
            await this.wait_until_finish(); 
            this.load(list_renderer, silent !== false);
        },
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
                        if(search_term == '' || app_title.toLowerCase().indexOf(search_term.toLowerCase()) >= 0)
                        {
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
                      
                    if(!version.startsWith(vc64web_version))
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
                        if(!version.startsWith(vc64web_version))
                        {
                            alert(`This snapshot has been taken with the older virtual C64 version ${version} and can not be loaded with the current version ${vc64web_version}, sorry. You can try to switch to an older version in the settings to run it.`);
                            return;
                        }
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

