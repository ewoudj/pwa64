// @ts-nocheck
/** Classic host script — migrate off @ts-nocheck incrementally. */
const default_app_title="c64 - start screen";
let global_apptitle=default_app_title;
let call_param_openROMS=false;
let call_param_2ndSID=null;
let call_param_navbar=null;
let call_param_wide=null;
let call_param_border=null;
let call_param_touch=null;
let call_param_dark=null;
let call_param_buttons=[];
let call_param_dialog_on_missing_roms=null;
let call_param_dialog_on_disk=null;
let call_param_SID=null;

const AudioContext = window.AudioContext || window.webkitAudioContext;
let audioContext = new AudioContext();
let audio_connected=false;
let current_audio_device='mono audio';

let v_joystick=null;
let v_fire=null;
let fixed_touch_joystick_base=false;
let stationaryBase = false;
let left_handed = false;

let load_sound = async function(url: any){
    let response = await fetch(url);
    let buffer = await response.arrayBuffer();
    let audio_buffer= await audioContext.decodeAudioData(buffer);
    return audio_buffer;
} 
let parallel_playing=0;
let keyboard_sound_volume=0.04;
let key_haptic_feedback=false;
let play_sound = function(audio_buffer: any, sound_volume: any=0.6){
        if(audio_buffer== null)
        {                 
            load_all_sounds();
            return;
        }
        if(parallel_playing>2 && audio_buffer==audio_df_step)
        {//not more than 3 stepper sounds at the same time
            return;
        }
        const source = audioContext.createBufferSource();
        source.buffer = audio_buffer;

        let gain_node = audioContext.createGain();
        gain_node.gain.value = sound_volume; 
        gain_node.connect(audioContext.destination);

        source.addEventListener('ended', () => {
            parallel_playing--;
        });
        source.connect(gain_node);
        source.start();
        parallel_playing++;
}   

let audio_df_insert=null;
let audio_df_eject=null;
let audio_df_step=null;
let audio_hd_step=null;
let audio_key_standard=null;
let audio_key_backspace=null;
let audio_key_space=null;

async function load_all_sounds()
{
    if(audio_df_insert==null)
        audio_df_insert=await load_sound('sounds/insert.mp3');
    if(audio_df_eject==null)
        audio_df_eject=await load_sound('sounds/eject.mp3');
    if(audio_df_step == null)
        audio_df_step=await load_sound('sounds/step.mp3');
    if(audio_key_standard == null)   
        audio_key_standard=await load_sound('sounds/key_standard.mp3');
    if(audio_key_backspace == null)   
        audio_key_backspace=await load_sound('sounds/key_backspace.mp3');
    if(audio_key_space == null)   
        audio_key_space=await load_sound('sounds/key_space.mp3');

}
load_all_sounds();

steamos_settings_focus = function(){};
is_settings_menu_open = function(){ return document.body.classList.contains('menu-panel-open'); };
handle_settings_keydown = function(_e: any){ return false; };
is_settings_text_field_active = function(){ return false; };
sd_start_gamepad_nav = function(){};
sd_stop_gamepad_nav = function(){};
// Chrome controls: never apply the shared .pop bounce (re-triggers on 2nd+ click).
const chrome_no_pop_click_ids = new Set([
    "button_show_menu",
    "button_keyboard",
    "button_resume",
]);

add_click=function(element: any, handler: any) {
    window.app = window.app || {};
    Object.defineProperty(window.app, element+"_click", {
        configurable: true,
        enumerable: true,
        writable: true,
        value: handler
    });

    let btn =document.getElementById(element)
    if(!btn) return;
    const skip_pop = chrome_no_pop_click_ids.has(element);
    let animating = false;
    if(!skip_pop) {
        btn.addEventListener('animationend', () => {
            btn.classList.remove('pop');
            animating = false;
        });
    }
    btn.addEventListener("pointerup",
     function () {
        if (!skip_pop && !animating) {
          animating = true;
          // void btn.offsetWidth; 
            btn.classList.add("pop");
        };
        handler();
    }); 
}



let floppy_has_disk=false;
let floppy_step_count=0;

const load_script= (url: any) => {
    return new Promise((resolve: any) =>
    {
        let script = document.createElement("script")
        script.type = "text/javascript";
        script.onload = resolve;
        script.src = url;
        document.getElementsByTagName("head")[0].appendChild(script);
    });
}

function ToBase64(u8: any) 
{
    return btoa(String.fromCharCode.apply(null, u8));
}

function FromBase64(str: any) {
    return atob(str).split('').map(function (c: any) { return c.charCodeAt(0); });
}

function html_encode(s: any) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#39;').replace(/"/g, '&#34;');
}


function get_parameter_link()
{
    let parameter_link=null;
    let param_pos = window.location.href.indexOf('#');
    let param_part = decodeURIComponent(window.location.href.substring(param_pos));
    if( param_pos >= 0 && param_part.startsWith("#{") &&
    param_part.endsWith("}"))
    {//json notation 
        /*
        #{"url":"http://csdb.dk/getinternalfile.php/205771/CopperBooze.prg","buttons": [{"title":"hello","key":"h","script": "alert('d2hpbGUobm90X3N0b3BwZWQodGhpc19pZCkpIHthd2FpdCBhY3Rpb24oIkE9Pjk5OW1zIik7fQ');"}] }
        #{"buttons":[{"position":"top:10vh;left:90vw","title":"hello","key":"h","run":true,"script":"d2hpbGUobm90X3N0b3BwZWQodGhpc19pZCkpIHthd2FpdCBhY3Rpb24oIkE9Pjk5OW1zIik7fQ=="}]}
        */
        call_obj = JSON.parse(param_part.substring(1), (key, value) => {            
            console.log(key); 
            if(key=='script_base64')
            {//base64decode
                return atob(value);
            }
            return value;
        });
        parameter_link = call_obj.url;
        
        call_param_openROMS=call_obj.openROMS === undefined ? null : call_obj.openROMS;
        call_param_dialog_on_missing_roms = call_obj.dialog_on_missing_roms === undefined ? null : call_obj.dialog_on_missing_roms;
        call_param_dialog_on_disk = call_obj.dialog_on_disk === undefined ? null : call_obj.dialog_on_disk;
        call_param_2ndSID = call_obj._2ndSID === undefined ? null : "enabled at $"+call_obj._2ndSID;
        call_param_SID = call_obj.SID === undefined ? null : call_obj.SID;
        call_param_navbar = call_obj.navbar === undefined ? null : call_obj.navbar==false ? "hidden": null;
        call_param_wide=call_obj.wide === undefined ? null : call_obj.wide;
        call_param_border=call_obj.border === undefined ? null : call_obj.border;
        call_param_touch=call_obj.touch === undefined ? null : call_obj.touch;
        call_param_dark=call_obj.dark === undefined ? null : call_obj.dark;
        if(call_obj.touch)
        {
            call_param_touch=true;
            register_v_joystick();   
        }
        if(call_obj.port1)
        {
            port1=call_param_touch != true ? "keys":"touch";          
            port2="none";
            sync_port_dropdown(1, port1);
            sync_port_dropdown(2, port2);
        }
        if(call_obj.port2)
        {
            port1="none";
            port2=call_param_touch != true ? "keys":"touch";
            sync_port_dropdown(1, port1);       
            sync_port_dropdown(2, port2);
        }
        
        
        if(call_obj.buttons !== undefined && call_param_buttons.length==0)
        {
            for(let b of call_obj.buttons)
            {
                if(b.position === undefined)
                {
                    b.position = "top:50vh;left:50vw";
                }
                if(b.script_base64 !== undefined){
                    b.script=b.script_base64;
                }
                if(b.lang === undefined)
                {
                    b.lang = "javascript";
                }
                b.transient = true;
                b.app_scope = true;
                b.id = 1000+call_param_buttons.length;
                if(b.key === undefined) b.key='';
                if(b.title === undefined) b.title='';
                call_param_buttons.push( b );
            }
        }
    }
    else
    {
        //hash style notation
        var call_url = window.location.href.split('#');
        if(call_url.length>1)
        {//there are # inside the URL
            //process settings 
            for(var i=1; i<call_url.length;i++)
            {//in case there was a # inside the parameter link ... rebuild that
                var token = call_url[i]; 
                
                if(parameter_link != null)
                {
                    parameter_link+="#"+token;
                }
                else if(token.startsWith("http"))
                {
                    parameter_link=token;
                }
                else
                { // it must be a setting
                    if(token.match(/openROMS=true/i))
                    {
                        call_param_openROMS=true;
                    }
                    else if(token.match(/2ndSID=.*/i))
                    {
                        var sid_addr=token.replace(/2ndSID=/i,"");
                        //for example #2ndSID=d420#http...
                        call_param_2ndSID = "enabled at $"+sid_addr; 
                    }
                    else if(token.match(/SID=.*/i))
                    {
                        var sid_addr=token.replace(/SID=/i,"");
                        call_param_SID = sid_addr; 
                    }
                    else if(token.match(/touch=true/i))
                    {
                        call_param_touch=true;
                        register_v_joystick();
                    }
                    else if(token.match(/port1=true/i))
                    {
                        port1=call_param_touch != true ? "keys":"touch";          
                        port2="none";     
                        sync_port_dropdown(1, port1);
                        sync_port_dropdown(2, port2);
                    }
                    else if(token.match(/port2=true/i))
                    {
                        port1="none";
                        port2=call_param_touch != true ? "keys":"touch";
                        sync_port_dropdown(1, port1);       
                        sync_port_dropdown(2, port2);
                    }
                    else if(token.match(/navbar=hidden/i))
                    {
                        call_param_navbar='hidden';
                    }
                    else if(token.match(/wide=(true|false)/i))
                    {
                        call_param_wide=token.match(/.*(true|false)/i)[1].toLowerCase() == 'true';
                    }
                    else if(token.match(/border=(true|false)/i))
                    {
                        call_param_border=token.match(/.*(true|false)/i)[1].toLowerCase() == 'true';
                    }
                    else if(token.match(/border=([01]([.][0-9]*)?)/i))
                    {//border=0.3
                        call_param_border=token.match(/border=([01]([.][0-9]*)?)/i)[1];
                    }
                    else if(token.match(/dark=(true|false)/i))
                    {
                        call_param_dark=token.match(/.*(true|false)/i)[1].toLowerCase() == 'true';
                    }
                    else if(token.match(/dialog_on_missing_roms=(true|false)/i))
                    {
                        call_param_dialog_on_missing_roms=token.match(/.*(true|false)/i)[1].toLowerCase() == 'true';
                    }
                    else if(token.match(/dialog_on_disk=(true|false)/i))
                    {
                        call_param_dialog_on_disk=token.match(/.*(true|false)/i)[1].toLowerCase() == 'true';
                    }
                }
            }
        }
    }
    return parameter_link;
}


var parameter_link__already_checked=false;

function load_parameter_link()
{
    if(parameter_link__already_checked)
      return;
    
    parameter_link__already_checked=true;
    var parameter_link = get_parameter_link();
    if(parameter_link != null)
    {
        setTimeout(() => {
            run_media_link("call_parameter", 0, parameter_link);
        }, 200);
    }
}


var wasm_first_run=null;
var required_roms_loaded =false;

var last_drive_event=0;
var msg_callback_stack = []
function fire_on_message( msg, callback_fn)
{
    var handler = new Object();
    handler.message = msg;
    handler.callback_fn = callback_fn;
    msg_callback_stack.push(handler); 
}

function wait_on_message(msg)
{
    return new Promise(resolve => fire_on_message(msg, resolve));
}

function check_ready_to_fire(msg)
{
    var execute_stack = [];
    var new_stack = [];
    while(msg_callback_stack.length>0)
    {
        var next = msg_callback_stack.pop();
        if(next.message==msg)
        {
            execute_stack.push(next.callback_fn);
        }
        else
        {
            new_stack.push(next);
        }
    }
    msg_callback_stack= new_stack;

    for(callback_fn of execute_stack)
    {
        callback_fn();
    }
}

async function disk_loading_finished()
{//await disk_loading_finished() before typing 'run'
    if(JSON.parse(wasm_rom_info()).drive_rom.startsWith("Patched"))
    {
        last_drive_event=wasm_get_cpu_cycles();
        while (wasm_get_cpu_cycles() < last_drive_event + 982000*1.6)
        {
            console.log("wait for disk_loading_finished: "+ wasm_get_cpu_cycles()+" "+last_drive_event);       
            await sleep(100);  
        }   
    }
    else
    {
        await wait_on_message("MSG_SER_BUSY");
        await wait_on_message("MSG_SER_IDLE");
        await wait_on_message("MSG_SER_BUSY");
        await wait_on_message("MSG_SER_IDLE");
    }
    console.log("detected disk_loading_finished: "+wasm_get_cpu_cycles()+" "+last_drive_event);
}   


function message_handler(msg, data1, data2)
{   
    queueMicrotask(()=>{
        message_handler_queue_worker( msg, data1, data2 )
    });
}
function message_handler_queue_worker(msg, data1, data2)
{
    //UTF8ToString(cores_msg);
    if(msg == "MSG_READY_TO_RUN")
    {
        //start it async
        setTimeout(function() { try{wasm_first_run=Date.now(); wasm_run();}catch(e){}},10);
        setTimeout(function() { 
            try{
                load_parameter_link();
                if(call_param_2ndSID!=null)
                {
                    set_2nd_sid(call_param_2ndSID);
                }
                if(call_param_SID!=null)
                {
                    set_sid_model(call_param_SID);
                }
                if(call_param_navbar=='hidden')
                {
                    // Menu starts closed; ensure it stays closed for navbar=hidden.
                    setTimeout(function(){
                        $('#navbar').collapse('hide');
                        document.body.classList.remove('menu-panel-open');
                        if(typeof set_menu_toggle_icon === 'function') set_menu_toggle_icon(false);
                    },500);
                }
                if(call_param_wide != null)
                {
                    use_wide_screen = call_param_wide;
                    scaleVMCanvas();
                    wide_screen_switch.prop('checked', use_wide_screen);
                }
                if(call_param_border != null)
                {
                    use_borderless = 1-call_param_border;
                    wasm_set_borderless(use_borderless);
                    borderless_switch.prop('checked', use_borderless);
                }

            }catch(e){}},
        150);
    }
    else if(msg == "MSG_ROM_MISSING")
    {        
        // Load from local storage; if still missing, install MEGA65 Open ROMs
        // automatically so first boot never shows a chooser.
        setTimeout(async function() {
            if(load_roms(true) == false)
            {
                get_parameter_link(); //just make sure the parameters are set
                await fetchOpenROMS();
            }
        },0);
 
    }
    else if(msg == "MSG_RUN")
    {
        required_roms_loaded=true;
        emulator_currently_runs=true;
        document.body.setAttribute('warpstate',Module._wasm_is_warping());
        try {
            if(typeof handle_run_for_resume === 'function')
                handle_run_for_resume();
            else
                restore_device_mounts();
        } catch (e: any) { console.error(e); }
        try {
            if(typeof sync_paused_system_ui === 'function')
                sync_paused_system_ui();
        } catch (e: any) { console.error(e); }
    }
    else if(msg == "MSG_PAUSE")
    {
        emulator_currently_runs=false;
        document.body.setAttribute('warpstate', 0);
        try {
            // Hidden snapshot capture halts the machine while the host still
            // counts it as running. MSG_PAUSE is delivered later, so a save
            // here would halt, snapshot and run a second time and silence audio.
            const host_paused = typeof running === 'undefined' || !running;
            if(host_paused && typeof request_system_resume_save === 'function')
                request_system_resume_save('pause');
        } catch (e: any) { console.error(e); }
        try {
            if(typeof sync_paused_system_ui === 'function')
                sync_paused_system_ui();
        } catch (e: any) { console.error(e); }
    }
    else if(msg === "MSG_WARP")
    {
        let is_warping = Module._wasm_is_warping();
        document.body.setAttribute('warpstate', is_warping);
        window.parent.postMessage({ msg: 'render_run_state', value: is_running(), is_warping:  is_warping },"*");
    }
    else if(msg == "MSG_RSH_UPDATE")
    {
        if(typeof update_retro_shell === 'function') update_retro_shell();
    }
    else if(msg == "MSG_RSH_DEBUGGER")
    {
        // data1: 0 = commander console, 1 = debugger console
        retro_shell_console_mode = data1 ? 'debugger' : 'commander';
        if(typeof update_retro_shell === 'function') update_retro_shell();
    }
    else if(msg == "MSG_RSH_CLOSE")
    {
        $('#modal_retro_shell').modal('hide');
    }
    else if(msg == "MSG_DISK_INSERT")
    {
        play_sound(audio_df_insert, drive_loudness);
        floppy_has_disk=true;
        try { refresh_disk_drive_rows(); } catch (e: any) {}
    }
    else if(msg == "MSG_DISK_EJECT")
    {
        $("#drop_zone").html(`file slot`);
        play_sound(audio_df_eject);
        try { refresh_disk_drive_rows(); } catch (e: any) {}
    }
    else if(msg == "MSG_VC1530_TAPE" || msg == "MSG_CRT_ATTACHED")
    {
        try { refresh_disk_drive_rows(); } catch (e: any) {}
    }
    else if(msg == "MSG_SNAPSHOT_RESTORED")
    {
        $("#drop_zone").html(`snapshot`);
        // Snapshot embeds its own media/config — refresh System UI from emu, not prefs.
        try { sync_ui_after_state_load(); } catch (e: any) { console.error(e); }
    }
    else if(msg == "MSG_SER_IDLE" || 
            msg == "MSG_SER_BUSY" || 
            msg.startsWith("MSG_DRIVE_")
        )
    {
        if(msg == "MSG_DRIVE_STEP")
        {
            floppy_step_count++;
            if(floppy_has_disk||floppy_step_count>1)
            { 
                play_sound(audio_df_step, drive_loudness);
               $("#drop_zone").html(`drv${8+data1} ${data2.toString().padStart(2, '0')}`);
            }
        }    
        
        try { last_drive_event = wasm_get_cpu_cycles(); } catch {};
        check_ready_to_fire(msg);
    }
    else if(msg == "MSG_RS232")
    {
        //rs232_message.push(data);
        rs232_message += String.fromCharCode(data1);
    }
    else if(msg =="MSG_PAL" || msg =="MSG_NTSC")
    {
//        wasm_get_config= Module.cwrap('wasm_get_config', 'number', ['string']);
        let vic = wasm_get_config("OPT_VIC_REVISION");
        let vic_rev=["PAL 50Hz 6569","PAL 50Hz 6569 R3","PAL 50Hz 8565","NTSC 60Hz 6567 R56A","NTSC 60Hz 6567","NTSC 60Hz 8562"];
        if(0 <= vic && vic<vic_rev.length) $("#button_vic_rev").text(vic_rev[vic]);
    }
    else if(msg == "MSG_CPU_JAMMED")
    {
        alert("The 6502 CPU has jammed, for example because it executed an illegal opcode. The emulator will now do a hard reset.");   
        _wasm_hard_reset();
        _wasm_run();
    }
}
rs232_message = "";
//rs232_message=[];

function rom_meta_key(storage_key){
    return storage_key + ".meta";
}

function set_rom_slot_meta(storage_key, meta){
    try {
        local_storage_set(rom_meta_key(storage_key), JSON.stringify(meta));
    } catch (e) {}
}

function get_rom_slot_meta(storage_key){
    try {
        var raw = local_storage_get(rom_meta_key(storage_key));
        if(raw == null) return null;
        return JSON.parse(raw);
    } catch (e) {
        return null;
    }
}

function clear_rom_slot_meta(storage_key){
    try { local_storage_remove(rom_meta_key(storage_key)); } catch (e) {}
}

function format_open_roms_status(fileName){
    var name = (fileName && String(fileName).trim()) ? String(fileName).trim() : "";
    return name ? ("MEGA65 Open ROMs · " + name) : "MEGA65 Open ROMs";
}

function format_firmware_rom_status(storage_key, info_key, empty_text){
    if(local_storage_get(storage_key) == null)
    {
        return empty_text;
    }

    var meta = get_rom_slot_meta(storage_key);
    if(meta)
    {
        if(meta.source === "open-roms")
        {
            return format_open_roms_status(meta.fileName);
        }
        if(meta.fileName && String(meta.fileName).trim())
        {
            return String(meta.fileName).trim();
        }
        if(meta.label && String(meta.label).trim())
        {
            return String(meta.label).trim();
        }
    }

    try {
        var title = JSON.parse(wasm_rom_info())[info_key];
        var title_text = (title && String(title).trim()) ? String(title).trim() : "";
        if(title_text && title_text !== "Unknown ROM")
        {
            // Older installs have no meta — map Open ROM core titles to a clear identity.
            if(title_text.startsWith("M.E.G.A") || /open\s*rom/i.test(title_text))
            {
                return "MEGA65 Open ROMs";
            }
            return title_text;
        }
    } catch (e) {}

    return "Installed";
}

async function installRomBytes(rom_name, byteArray, meta){
    var romtype = wasm_loadfile(rom_name, byteArray, byteArray.byteLength);
    if(romtype != "")
    {
        var storage_key = romtype + ".bin";
        local_storage_set(storage_key, ToBase64(byteArray));
        var slot_meta = meta || { source: "file", fileName: rom_name };
        if(!slot_meta.fileName && rom_name)
        {
            slot_meta.fileName = rom_name;
        }
        set_rom_slot_meta(storage_key, slot_meta);
        return true;
    }
    return false;
}

async function fetchOpenROMS(){
    // Prefer bundled MEGA65 Open ROMs under /roms/; fall back to upstream bin.
    const open_rom_sources = [
        { local: "roms/basic_generic.rom", remote: "https://mega65.github.io/open-roms/bin/basic_generic.rom" },
        { local: "roms/kernal_generic.rom", remote: "https://mega65.github.io/open-roms/bin/kernal_generic.rom" },
        { local: "roms/chargen_openroms.rom", remote: "https://mega65.github.io/open-roms/bin/chargen_pxlfont_2.3.rom" },
    ];

    await Promise.all(open_rom_sources.map(async (src) => {
        const try_urls = [src.local, src.remote];
        let installed = false;
        for (const url of try_urls) {
            try {
                const response = await fetch(url);
                if(!response.ok)
                {
                    continue;
                }
                var arrayBuffer = await response.arrayBuffer();
                var byteArray = new Uint8Array(arrayBuffer);
                var rom_url_path = response.url.split('/');
                var rom_name = rom_url_path[rom_url_path.length-1].split('?')[0];
                if(await installRomBytes(rom_name, byteArray, {
                    source: "open-roms",
                    fileName: rom_name,
                    label: "MEGA65 Open ROMs"
                }))
                {
                    installed = true;
                    break;
                }
            } catch (e) {
                console.log("could not install system rom file", url, e);
            }
        }
        if(!installed)
        {
            console.log("failed to install open rom", src.local);
        }
    }));
    load_roms(false);
    try { refresh_firmware_panel_status(); } catch(e){}
}


/**
 * load_roms
 * Install stored ROMs into the core (optional) and refresh Firmware panel status.
 *
 * @param {*} install_to_core true when we should load roms from local storage into the core.
 */
function refresh_firmware_panel_status(){
    var set_status = function(el_id, storage_key, info_key, empty_text){
        var el = document.getElementById(el_id);
        if(!el) return;
        el.textContent = format_firmware_rom_status(storage_key, info_key, empty_text);
    };
    set_status("firmware_kernal_status", "kernal_rom.bin", "kernal", "Not installed");
    set_status("firmware_basic_status", "basic_rom.bin", "basic", "Not installed");
    set_status("firmware_chargen_status", "char_rom.bin", "charset", "Not installed");
    set_status("firmware_1541_status", "vc1541_rom.bin", "drive_rom", "Not installed (optional for .prg/.crt/.tap)");
}

function load_roms(install_to_core){
    var loadStoredItem= function (item_name){
        var stored_item = local_storage_get(item_name); 
        if(stored_item != null)
        {
            var restoredbytearray = Uint8Array.from(FromBase64(stored_item));
            if(install_to_core)
            {
                romtype = wasm_loadfile(item_name, restoredbytearray, restoredbytearray.byteLength);
                if(!romtype.endsWith("rom"))
                {//in case the core thinks rom is not valid anymore delete it
                    local_storage_remove(item_name);
                    clear_rom_slot_meta(item_name);
                    return null;
                }
            }
            return restoredbytearray;
        }
        else
        {
            return null;
        }
    }
    
    var all_fine = true;
    try{
        if (loadStoredItem('basic_rom.bin')==null){
            all_fine=false;
        }
        if (loadStoredItem('kernal_rom.bin')==null){
            all_fine=false;
        }
        if (loadStoredItem('char_rom.bin')==null){
            all_fine=false;
        }
        var the_rom=loadStoredItem('vc1541_rom.bin'); 
        if (the_rom==null){
            var param_link=get_parameter_link();
            if( 
                param_link != null &&
                param_link.match(/[.](d64|g64)$/i) != null 
            )
            {
                all_fine=false;
            }
        }
    } catch(e){}
    try { refresh_firmware_panel_status(); } catch(e){}
    return all_fine;
}

function dragover_handler(ev) {
    ev.preventDefault();
    ev.stopPropagation();
    ev.dataTransfer.dropEffect = 'copy';
}

async function drop_handler(ev) {
    ev.preventDefault();
    ev.stopPropagation();

    var dt = ev.dataTransfer;
 
    if( dt.items ) {
        for (item of dt.items) {
            if (item.kind == "file") 
            {
                var f = item.getAsFile();
                pushFile(f);
                break;
            }
            else if (item.kind == "string") 
            {
                alert("Sorry, only C64 files (.g64, .d64, .t64, .crt, .prg, .tap, .vc64, .zip) are currently supported.");
                break;
            }
        }
    }
    else {
        for (var i=0; i < dt.files.length; i++) {
            pushFile(dt.files[i]);
            break;
        }
    }
}

function handleFileInput(_event?: any)
{
    var myForm = document.getElementById('theFileInput') as HTMLFormElement | null;
    if(!myForm) return false;
    var myfiles = (myForm.elements.namedItem('theFileDialog') as HTMLInputElement | null)?.files;
    if(!myfiles) return false;
    for (var i=0; i < myfiles.length; i++) {
        pushFile(myfiles[i]);
        break;
    }
    return false;
}

function handleRunFileInput(_event?: any)
{
    var from_event = _event && _event.target && (_event.target as HTMLInputElement).files;
    // Same input as Devices → Insert (delivers a real FileList on iOS).
    var input = document.getElementById('device_insert_filedialog') as HTMLInputElement | null;
    var myfiles = from_event || (input && input.files) || null;
    if(!myfiles || !myfiles.length) return false;
    file_pick_intent = 'run';
    device_insert_target = null;
    pushFile(myfiles[0]);
    return false;
}


file_slot_file_name = null;
file_slot_file = null;
current_side = 0; // 0 = no side loaded, 1 = side1/sideA, 2 = side2/sideB, etc.
last_zip_archive_name = null;
last_zip_archive = null;
used_side_numbers = []; // Track which side numbers have been used with their filenames
// Live System → Devices group row subtitles (filename last inserted into each device).
drive_disk_names = {8: '', 9: ''};
drive_disk_bytes = {8: null, 9: null};
tape_device_name = '';
tape_device_bytes = null;
cart_device_name = '';
cart_device_bytes = null;
/** Armed before wasm_loadfile of a .vc64; consumed by sync_ui_after_state_load. */
pending_state_media_names = null;

function collect_device_media_names()
{
    return {
        disk8: String(drive_disk_names[8] || ''),
        disk9: String(drive_disk_names[9] || ''),
        tape: String(tape_device_name || ''),
        cart: String(cart_device_name || '')
    };
}

function arm_state_media_names(names: any)
{
    if(!names || typeof names !== 'object')
    {
        pending_state_media_names = null;
        return;
    }
    pending_state_media_names = {
        disk8: String(names.disk8 || ''),
        disk9: String(names.disk9 || ''),
        tape: String(names.tape || ''),
        cart: String(names.cart || '')
    };
}

function basename_media_label(name: any)
{
    if(!name) return '';
    const s = String(name);
    const slash = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
    return slash >= 0 ? s.slice(slash + 1) : s;
}

function download_media_bytes(filename: any, bytes: any)
{
    if(!filename || !bytes || !bytes.byteLength) return;
    const blob_data = new Blob([bytes], {type: 'application/octet-binary'});
    const url = window.URL.createObjectURL(blob_data);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = url;
    a.download = basename_media_label(filename) || 'media.bin';
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    a.remove();
}

export_disk_in_drive = function(drive: any)
{
    // Prefer the original inserted bytes (.d64/.g64) when still tracked.
    try {
        const tracked = drive_disk_bytes[drive];
        const tracked_name = drive_disk_names[drive];
        if(tracked && tracked.byteLength && tracked_name && /\.(d64|g64)$/i.test(String(tracked_name)))
        {
            download_media_bytes(tracked_name, tracked);
            return;
        }
    } catch (e: any) {}

    let d64_json = wasm_export_disk(drive);
    let d64_obj = JSON.parse(d64_json);
    let d64_buffer = new Uint8Array(Module.HEAPU8.buffer, d64_obj.address, d64_obj.size);
    let filebuffer = d64_buffer.slice(0,d64_obj.size);
    let blob_data = new Blob([filebuffer], {type: 'application/octet-binary'});
    Module._wasm_delete_disk();

    const url = window.URL.createObjectURL(blob_data);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = url;

    let app_name = drive_disk_names[drive]
        || $("#input_app_title").val()
        || global_apptitle
        || "disk";
    let extension_pos = app_name.indexOf(".");
    if(extension_pos >=0)
    {
        app_name = app_name.substring(0,extension_pos);
    }
    a.download = app_name+'.d64';
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
};

device_insert_target = null;

function device_disk_present(dn: any)
{
    try {
        if(typeof wasm_has_disk === 'function')
            return !!wasm_has_disk("drive"+dn);
    } catch (e: any) {}
    return !!drive_disk_names[dn];
}

function device_tape_present()
{
    try {
        if(typeof wasm_has_tape === 'function')
            return !!wasm_has_tape();
    } catch (e: any) {}
    return !!tape_device_name;
}

function device_cart_present()
{
    try {
        if(typeof wasm_expansion_port_info === 'function')
            return !!wasm_expansion_port_info();
    } catch (e: any) {}
    return !!cart_device_name;
}

function set_device_menu_media_actions(row: HTMLElement | null, present: boolean)
{
    if(!row) return;
    const menu = row.querySelector('.dropdown-menu');
    if(!menu) return;
    menu.querySelectorAll('a.dropdown-item[data-device-action="eject"], a.dropdown-item[data-device-action="download"]').forEach(function(el: any){
        if(present) el.removeAttribute('hidden');
        else el.setAttribute('hidden', '');
    });
}

// Devices → Insert: dropdown-item click → accept → clear → input.click().
// Media → File…: same #device_insert_filedialog, moved onto the File… button as
// an opacity-0 overlay while Media is active (iOS needs a native tap to open,
// and that input is the one that actually delivers a FileList after pick).
function openFilePicker(input: HTMLInputElement | null, accept?: string)
{
    if(!input) return;
    if(accept != null) input.accept = accept;
    input.value = '';
    input.click();
}

const RUN_FILE_ACCEPT = '.g64,.d64,.t64,.crt,.prg,.tap,.vc64,.zip,application/octet-stream';

var _file_picker_diag_timer: any = 0;
function show_file_picker_diag(message: string)
{
    try {
        var el = document.getElementById('file_picker_diag_toast');
        if(!el)
        {
            el = document.createElement('div');
            el.id = 'file_picker_diag_toast';
            el.setAttribute('role', 'status');
            document.body.appendChild(el);
        }
        el.textContent = message;
        el.style.display = 'block';
        if(_file_picker_diag_timer) clearTimeout(_file_picker_diag_timer);
        _file_picker_diag_timer = setTimeout(function() {
            el!.style.display = 'none';
        }, 6000);
    } catch (_e: any) {
        try { alert(message); } catch (_e2: any) {}
    }
}

function place_device_insert_input(mode: 'devices' | 'run_file')
{
    const input = document.getElementById('device_insert_filedialog') as HTMLInputElement | null;
    const home = document.getElementById('device_insert_home');
    const wrap = document.getElementById('run_file_wrap');
    if(!input || !home || !wrap) return;
    if(mode === 'run_file')
    {
        if(input.parentElement !== wrap) wrap.appendChild(input);
        input.classList.remove('sd-file-input-parked');
        input.classList.add('sd-file-btn-hit');
        input.accept = RUN_FILE_ACCEPT;
        input.removeAttribute('aria-hidden');
        input.setAttribute('aria-label', 'File…');
        input.removeAttribute('tabindex');
        input.removeAttribute('style');
    }
    else
    {
        if(input.parentElement !== home) home.appendChild(input);
        input.classList.remove('sd-file-btn-hit');
        input.classList.add('sd-file-input-parked');
        input.removeAttribute('accept');
        input.setAttribute('aria-hidden', 'true');
        input.removeAttribute('aria-label');
        input.setAttribute('tabindex', '-1');
        input.removeAttribute('style');
    }
}

function open_device_insert_picker(kind: string, drive?: number)
{
    place_device_insert_input('devices');
    const input = document.getElementById('device_insert_filedialog') as HTMLInputElement | null;
    if(!input) return;
    file_pick_intent = 'upload';
    device_insert_target = { kind: kind, drive: drive };
    // Include application/octet-stream: iOS Safari ignores unknown C64
    // extensions and maps .crt to certificates without a binary MIME hint.
    var accept =
        kind === 'disk' ? '.g64,.d64,application/octet-stream' :
        kind === 'tape' ? '.t64,.tap,application/octet-stream' :
        '.crt,application/octet-stream';
    openFilePicker(input, accept);
}

// Gamepad / non-touch fallback. Touch File… hits the shared input overlay.
function open_run_file_picker()
{
    file_pick_intent = 'run';
    device_insert_target = null;
    place_device_insert_input('run_file');
    const input = document.getElementById('device_insert_filedialog') as HTMLInputElement | null;
    if(!input)
    {
        show_file_picker_diag('File…: #device_insert_filedialog missing');
        return;
    }
    openFilePicker(input, RUN_FILE_ACCEPT);
}

async function handle_device_insert_file(file: File)
{
    const target = device_insert_target;
    device_insert_target = null;
    if(!target || !file) return;

    const name = String(file.name || '');
    const ok =
        (target.kind === 'disk' && /\.(g64|d64)$/i.test(name)) ||
        (target.kind === 'tape' && /\.(t64|tap)$/i.test(name)) ||
        (target.kind === 'cart' && /\.crt$/i.test(name));
    if(!ok)
    {
        alert(
            target.kind === 'disk' ? 'Please choose a .g64 or .d64 disk file.' :
            target.kind === 'tape' ? 'Please choose a .t64 or .tap tape file.' :
            'Please choose a .crt cartridge file.'
        );
        return;
    }

    try {
        const arrayBuffer = await file.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);
        file_slot_file_name = name;
        file_slot_file = bytes;
        try {
            pending_media_file_id = await save_media_file(name, bytes, false);
        } catch (e: any) {
            console.error(e);
            pending_media_file_id = null;
        }

        force_run_file_autos = false;
        $('#auto_reset').prop('checked', false);
        $('#auto_load').prop('checked', false);
        $('#auto_run').prop('checked', false);
        $('#auto_press_play').prop('checked', false);
        $('#div_zip_content').hide();
        $('#button_eject_zip').hide();

        if(target.kind === 'disk')
            insert_file(target.drive || 8);
        else
            insert_file(0);
        try { load_media_library(true); } catch (e: any) { console.error(e); }
    } catch (e: any) {
        console.error(e);
        alert(e && e.message ? e.message : String(e));
    }
}

function eject_device_disk(dn: number)
{
    try { wasm_eject_disk("drive"+dn); } catch (e: any) {}
    drive_disk_names[dn] = '';
    drive_disk_bytes[dn] = null;
    persist_device_mount('disk' + dn, null);
    refresh_disk_drive_rows();
}

function eject_device_tape()
{
    try {
        if(typeof wasm_eject_tape === 'function') wasm_eject_tape();
        else {
            try { wasm_press_stop(); } catch (e: any) {}
            try { wasm_rewind(); } catch (e: any) {}
        }
    } catch (e: any) {}
    tape_device_name = '';
    tape_device_bytes = null;
    persist_device_mount('tape', null);
    refresh_disk_drive_rows();
}

function eject_device_cart()
{
    try {
        if(typeof wasm_detach_cartridge === 'function') wasm_detach_cartridge();
    } catch (e: any) {}
    cart_device_name = '';
    cart_device_bytes = null;
    persist_device_mount('cart', null);
    refresh_disk_drive_rows();
}

function bind_device_more_menus()
{
    const input = document.getElementById('device_insert_filedialog') as HTMLInputElement | null;
    if(input && !(input as any)._device_insert_bound)
    {
        (input as any)._device_insert_bound = true;
        // Shared Insert + File… change path. Capture File first; clear only after
        // the async read starts/finishes — early value='' can empty the File on iOS.
        input.addEventListener('change', function(ev: any) {
            const from_ev = ev && ev.target && (ev.target as HTMLInputElement).files;
            const files = from_ev || input.files;
            const file = files && files[0];
            const insert_target = device_insert_target;
            const want_run = file_pick_intent === 'run' && !insert_target;
            if(!file)
            {
                device_insert_target = null;
                if(want_run || file_pick_intent === 'run')
                    show_file_picker_diag('File…: picker returned no file');
                file_pick_intent = 'upload';
                input.value = '';
                return;
            }
            // Keep the File alive across the await; clear in finally.
            const run_load = async function() {
                try {
                    if(insert_target)
                    {
                        file_pick_intent = 'upload';
                        await handle_device_insert_file(file);
                    }
                    else
                    {
                        file_pick_intent = 'run';
                        await pushFile(file);
                    }
                } catch (e: any) {
                    console.error(e);
                    show_file_picker_diag('File…: load failed');
                    try { alert(e && e.message ? e.message : String(e)); } catch (_e: any) {}
                } finally {
                    input.value = '';
                }
            };
            run_load();
        });
    }

    document.querySelectorAll('.sd-row[data-device-kind]').forEach(function(row: any){
        if(row._device_menu_bound) return;
        row._device_menu_bound = true;
        const menu = row.querySelector('.dropdown-menu');
        if(!menu) return;
        menu.querySelectorAll('a.dropdown-item[data-device-action]').forEach(function(link: any){
            link.addEventListener('click', function(ev: any){
                ev.preventDefault();
                ev.stopPropagation();
                const action = link.getAttribute('data-device-action');
                const kind = row.getAttribute('data-device-kind') || '';
                const drive = Number(row.getAttribute('data-device-drive') || 0);
                try { hide_open_sd_dropdowns(); } catch (e: any) {}
                if(action === 'insert')
                {
                    open_device_insert_picker(kind, drive || undefined);
                }
                else if(action === 'eject')
                {
                    if(kind === 'disk') eject_device_disk(drive);
                    else if(kind === 'tape') eject_device_tape();
                    else if(kind === 'cart') eject_device_cart();
                }
                else if(action === 'download')
                {
                    if(kind === 'disk')
                    {
                        if(device_disk_present(drive)) export_disk_in_drive(drive);
                    }
                    else if(kind === 'tape')
                    {
                        download_media_bytes(tape_device_name, tape_device_bytes);
                    }
                    else if(kind === 'cart')
                    {
                        download_media_bytes(cart_device_name, cart_device_bytes);
                    }
                }
            });
        });
    });
}

refresh_disk_drive_rows = function() {
    let two_drives = false;
    try {
        two_drives = wasm_get_config("DRIVE_CONNECT", 8) == 1
            && wasm_get_config("DRIVE_CONNECT", 9) == 1;
    } catch (e: any) {
        try {
            two_drives = Number(load_setting('floppy_drive_count', '1')) === 2;
        } catch (e2: any) {}
    }
    const row9 = document.getElementById('disk_drive9_row');
    if(row9) row9.hidden = !two_drives;

    for(const dn of [8, 9] as const)
    {
        // Tracked names stay until explicit eject. wasm_has_disk is false during
        // the async insert/swap animation (and MSG_DISK_EJECT mid-swap), so clearing
        // here made the row flash the filename then stick on "No disk".
        const tracked = basename_media_label(drive_disk_names[dn]);
        let has = false;
        try {
            if(typeof wasm_has_disk === 'function')
                has = !!wasm_has_disk("drive"+dn);
        } catch (e: any) {}
        const present = has || !!drive_disk_names[dn];
        // Without a tracked/restored filename, snapshot media shows Mounted.
        const label = tracked || (has ? 'Mounted' : 'No disk');
        const el = document.getElementById('disk_drive'+dn+'_name');
        if(el) el.textContent = label;
        set_device_menu_media_actions(document.getElementById('disk_drive'+dn+'_row'), present);
    }

    let has_tape = false;
    try {
        if(typeof wasm_has_tape === 'function')
            has_tape = !!wasm_has_tape();
    } catch (e: any) {}
    const tape_tracked = basename_media_label(tape_device_name);
    const tape_present = has_tape || !!tape_device_name;
    const tape_label = tape_tracked || (has_tape ? 'Mounted' : 'Empty');
    const tape_el = document.getElementById('tape_device_name');
    if(tape_el) tape_el.textContent = tape_label;
    set_device_menu_media_actions(document.getElementById('tape_device_row'), tape_present);

    let has_cart = false;
    try {
        if(typeof wasm_expansion_port_info === 'function')
            has_cart = !!wasm_expansion_port_info();
    } catch (e: any) {}
    const cart_tracked = basename_media_label(cart_device_name);
    const cart_present = has_cart || !!cart_device_name;
    const cart_label = cart_tracked || (has_cart ? 'Attached' : 'Empty');
    const cart_el = document.getElementById('cart_device_name');
    if(cart_el) cart_el.textContent = cart_label;
    set_device_menu_media_actions(document.getElementById('cart_device_row'), cart_present);
};

// Function to scan all files and build used_side_numbers
function scan_files_for_sides(files) {
    used_side_numbers = []; // Reset the array
    
    // First pass: collect all d64 files
    const d64_files = [];
    Object.values(files).forEach(file => {
        if (!file.dir && !file.name.startsWith("__MACOSX") &&
            (
                file.name.toLowerCase().endsWith('.d64') ||
                file.name.toLowerCase().endsWith('.g64')
            )
        ) {
            d64_files.push(file.name);
        }
    });
    
    // Sort files alphabetically for consistent ordering
    d64_files.sort();
    
    // Assign sequential numbers starting from 1
    d64_files.forEach((filename, index) => {
        used_side_numbers.push({ 
            side: index + 1,  // Start from 1
            filename: filename 
        });
    });
    
    // Sort by side number for easier debugging
    used_side_numbers.sort((a, b) => a.side - b.side);
}

// Function to get the side number for a filename
function get_side_number(filename) {
    const entry = used_side_numbers.find(e => e.filename === filename);
    return entry ? entry.side : 0;
}

// 'upload' = drag/drop or library add (options dialog); 'run' = Media → Run file (auto run, no options dialog).
file_pick_intent = 'upload';
// When true, disk/tape option modal is skipped and auto reset/load/run stay forced on.
force_run_file_autos = false;

// Non-disk containers wasm_loadfile injects/mounts — never type LOAD"*" from drive 8.
function file_skips_disk_load(name)
{
    return !!(name && String(name).match(/[.](prg|t64|crt|vc64)$/i));
}

function apply_run_file_auto_flags()
{
    // .prg/.t64 (and crt/vc64) are handled by wasm_loadfile — never disk LOAD.
    var skip_load = file_skips_disk_load(file_slot_file_name);
    $("#auto_reset").prop('checked', true);
    $("#auto_load").prop('checked', !skip_load);
    $("#auto_run").prop('checked', true);
    $("#auto_press_play").prop('checked', true);
    reset_before_load = true;
    do_auto_load = !skip_load;
    do_auto_run = true;
    do_auto_press_play = true;
}

function run_file_without_options_dialog()
{
    force_run_file_autos = true;
    apply_run_file_auto_flags();

    $("#file_slot_dialog_label").html(" "+file_slot_file_name);
    $("#button_insert_file").removeAttr("disabled");
    $("#div_zip_content").hide();
    $("#button_eject_zip").hide();
    $("#no_disk_rom_msg").hide();

    if(file_slot_file_name && file_slot_file_name.match(/[.](zip)$/i))
    {
        // ZIP still needs an inner file pick — reuse dialog path with flags pre-set.
        configure_file_dialog(true);
        return;
    }

    if(file_slot_file_name && file_slot_file_name.match(/[.](d64|g64)$/i))
    {
        selected_drive = 8;
        insert_file(8);
        force_run_file_autos = false;
        return;
    }

    if(file_slot_file_name && file_slot_file_name.match(/[.]tap$/i))
    {
        insert_file(0);
        force_run_file_autos = false;
        return;
    }

    // prg / t64 / crt / vc64 and other mountables
    insert_file(0);
    force_run_file_autos = false;
}

async function pushFile(file: any) {
    if(!file) return;
    var intent = file_pick_intent === 'run' ? 'run' : 'upload';
    file_pick_intent = 'upload';
    // Same load shape as handle_device_insert_file (Insert disk — works on iOS).
    try {
        var arrayBuffer = await file.arrayBuffer();
        var bytes = new Uint8Array(arrayBuffer);
        if(!bytes.byteLength)
        {
            try { alert('The selected file is empty.'); } catch (_e: any) {}
            return;
        }
        file_slot_file_name = file.name;
        file_slot_file = bytes;
        var mark_run = intent === 'run';
        try {
            pending_media_file_id = await save_media_file(file_slot_file_name, file_slot_file, mark_run);
        } catch (e: any) {
            console.error(e);
            pending_media_file_id = null;
        }
        try { load_media_library(true); } catch (e: any) { console.error(e); }

        if(intent === 'run')
        {
            // Same order as Recents → Run (load_media_file_by_id): insert/run
            // first, then close settings. Closing first was a band-aid; Insert
            // disk loads while the panel is still open.
            run_file_without_options_dialog();
            try { $('#navbar').collapse('hide'); } catch (e: any) {}
        }
        else
        {
            configure_file_dialog();
        }
    } catch (e: any) {
        console.error(e);
        try { alert(e && e.message ? e.message : String(e)); } catch (_e: any) {}
    }
}

function configure_file_dialog(reset=false)
{
    reset_before_load=reset;

    try{
            $("#file_slot_dialog_label").html(" "+file_slot_file_name);
            //configure file_slot

            var auto_load = false;
            var auto_press_play = false;
            var auto_run = false;
            var skip_options_dialog = !!force_run_file_autos;
            if(skip_options_dialog)
            {
                apply_run_file_auto_flags();
                // .prg/.t64/crt/vc64: no disk LOAD; disks/.tap still auto-load.
                auto_load = !!do_auto_load;
                auto_press_play = true;
                auto_run = true;
                reset_before_load = true;
            }

            $("#button_insert_file").removeAttr("disabled");
            $("#div_zip_content").hide();
            $("#button_eject_zip").hide();
            $("#no_disk_rom_msg").hide();

            var return_icon=`&nbsp;<svg width="1em" height="1em" viewBox="0 0 16 16" class="bi bi-arrow-return-left" fill="currentColor" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" d="M14.5 1.5a.5.5 0 0 1 .5.5v4.8a2.5 2.5 0 0 1-2.5 2.5H2.707l3.347 3.346a.5.5 0 0 1-.708.708l-4.2-4.2a.5.5 0 0 1 0-.708l4-4a.5.5 0 1 1 .708.708L2.707 8.3H12.5A1.5 1.5 0 0 0 14 6.8V2a.5.5 0 0 1 .5-.5z"/></svg>`;

            if(file_slot_file_name.match(/[.](prg|t64)$/i)) 
            {
                auto_run = true;
                auto_load = false; // wasm_loadfile injects; never LOAD"*" from disk
                reset_before_load = true; //when flashing a prg always reset
            }
            else if(file_slot_file_name.match(/[.]tap$/i)) 
            {
                $("#div_auto_load").show(); auto_load = true;
                $("#div_auto_press_play").show(); auto_press_play = true;
                $("#div_auto_run").hide(); auto_run = skip_options_dialog ? true : false;
                $("#button_insert_file").html("Insert tape"+return_icon);
                if(skip_options_dialog)
                {
                    insert_file(0);
                    force_run_file_autos = false;
                }
                else
                {
                    $("#modal_file_slot").modal();
                }
            }
            else if(file_slot_file_name.match(/[.](d64|g64)$/i)) 
            {
                // If loading from ZIP and there's a previous side, insert directly without dialog
                if (last_zip_archive_name !== null && current_side > 0) {
                    auto_load = false;
                    auto_run = false;
                    reset_before_load = false;
                    insert_file(selected_drive);
                    return;
                }
                
                // Normal case: show dialog with options
                $("#div_auto_load").show();  
                auto_load = true;
                $("#div_auto_run").show(); 
                auto_run = true;
                $("#div_auto_reset").show();
                
                $("#div_auto_press_play").hide();
                $("#button_insert_file").html("Insert disk"+return_icon);
                
                if (local_storage_get('vc1541_rom.bin')==null)
                {
                    $("#no_disk_rom_msg").show();
                    $("#button_insert_file").attr("disabled", true);
                }
                if(call_param_dialog_on_disk == false || skip_options_dialog)
                {
                    selected_drive = 8; // default to drive 8 if not specified
                    insert_file(selected_drive);
                    force_run_file_autos = false;
                }
                else
                {
                    $("#modal_file_slot").modal();
                }
            }
            else if(file_slot_file_name.match(/[.](crt)$/i)) 
            {
            }
            else if(file_slot_file_name.match(/[.](zip)$/i)) 
            {
                $("#div_auto_load").hide();
                $("#div_auto_press_play").hide();
                $("#div_auto_run").hide();
                $("#div_auto_reset").hide();

                $("#div_zip_content").show();
                $("#button_eject_zip").show();
                $("#button_eject_zip").click(function(){
                    $("#modal_file_slot").modal('hide');
                    last_zip_archive_name = null;
                    last_zip_archive = null;
                    current_side = 0; // Reset side counter when ejecting ZIP
                    used_side_numbers = []; // Reset used side numbers
                    $("#drop_zone").html("file slot");
                    $("#drop_zone").css("border", "");
                });

                var zip = new JSZip();
                zip.loadAsync(file_slot_file).then(function (zip: any) {
                    var list='<ul id="ui_file_list" class="list-group">';
                    var mountable_count=0;
                    var mountable_files = [];
                    var next_side_to_select = current_side + 1;
                    
                    // First scan all files to build used_side_numbers
                    scan_files_for_sides(zip.files);
                    
                    // Helper function to check if a file is the next side
                    function is_next_side(filename: any, next_side: any) {
                        const entry = used_side_numbers.find((e: any) => e.filename === filename);
                        return entry && entry.side === next_side;
                    }
                    
                    zip.forEach(function (relativePath: any, zipfile: any){
                        if(!relativePath.startsWith("__MACOSX"))
                        {
                            var mountable = relativePath.toLowerCase().match(/[.](zip|prg|t64|d64|g64|tap|crt|vc64)$/i);
                            var next_side = false;
                            
                            if (mountable) {
                                next_side = is_next_side(relativePath, next_side_to_select);
                            }
                            
                            list+='<li '+
                            (mountable ? 'id="li_fileselect'+mountable_count+'"':'')
                            +' class="list-group-item list-group-item-action'+ 
                                (mountable ? '':' disabled')+'">'+relativePath+'</li>';
                            
                            if(mountable) {
                                mountable_files.push({
                                    path: relativePath,
                                    index: mountable_count,
                                    is_next_side: next_side
                                });
                                mountable_count++;
                            }
                        }
                    });
                    list += '</ul>';
                    $("#div_zip_content").html("Select a file<br><br>"+ list);
                    
                    queueMicrotask(()=> {                   
                        // Find and select the appropriate file
                        let file_to_select = mountable_files.find((f: any) => f.is_next_side);
                        if(!file_to_select && mountable_count == 1)
                        {//if there is only one file is mountable, also select it, so that the user can hit mount
                            file_to_select = mountable_files[0];
                        }
                        
                        if (file_to_select) {
                            $('#li_fileselect' + file_to_select.index).click();
                        } 
                    });

                    $('#ui_file_list li').click( function (e: any) {
                        e.preventDefault();
                        if(typeof uncompress_progress !== 'undefined' && uncompress_progress!=null)
                        {
                            return;
                        }
                        $(this).parent().find('li').removeClass('active');
                        $(this).addClass('active');
                        $("#button_insert_file").attr("disabled", true);
                        var path = $(this).text();
                        uncompress_progress='0';
                        zip.file(path).async("uint8array", 
                            function updateCallback(metadata: any) {
                                let current_progress=metadata.percent.toFixed(0);
                                if(uncompress_progress != current_progress)
                                {
                                    uncompress_progress = current_progress;
                                    $("#button_insert_file").html(`extract ${uncompress_progress}%`);
                                }
                            }).then(function (u8: any) {
                                file_slot_file_name=path;
                                file_slot_file=u8;
                    
                           /*     if(mountable_count==1)
                                {//in case that there was only one mountable file in the zip, auto mount it
                                    configure_file_dialog(reset_before_load);
                                }        
                                else*/
                                {//file is ready to insert
                                    $("#button_insert_file").html("Mount file"+return_icon);
                                    $("#button_insert_file").removeAttr("disabled");
                                }
                                uncompress_progress=null;
                            });
                    });

                    if(mountable_count>1)
                    {
                        last_zip_archive_name = file_slot_file_name;
                        last_zip_archive = file_slot_file;

                        $("#drop_zone").html('<svg width="1.3em" height="1.3em" viewBox="0 0 16 16" class="bi bi-archive-fill" fill="currentColor" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" d="M12.643 15C13.979 15 15 13.845 15 12.5V5H1v7.5C1 13.845 2.021 15 3.357 15h9.286zM5.5 7a.5.5 0 0 0 0 1h5a.5.5 0 0 0 0-1h-5zM.8 1a.8.8 0 0 0-.8.8V3a.8.8 0 0 0 .8.8h14.4A.8.8 0 0 0 16 3V1.8a.8.8 0 0 0-.8-.8H.8z"/></svg> zip');
                        $("#drop_zone").css("border", "3px solid var(--green)");
                    }
                    else
                    {
                        $("#drop_zone").html("file slot");
                        $("#drop_zone").css("border", "");

                        last_zip_archive_name = null;
                        last_zip_archive = null; 
                    }

                    if(mountable_count>=1)
                    {
                        $("#modal_file_slot").modal();
                    }
                });

                                    $("#button_insert_file").html("Mount file"+return_icon);
                $("#button_insert_file").attr("disabled", true);
            }

            $("#auto_reset").prop('checked', reset_before_load);
            $("#auto_load").prop('checked', auto_load);
            $("#auto_press_play").prop('checked', auto_press_play);
            $("#auto_run").prop('checked', auto_run);    

            if(file_slot_file_name.match(/[.](prg|t64|crt|vc64)$/i))
            {
                insert_file();
            }

    } catch (e: any) {
        console.log(e);
    }
}

selected_drive=0;
last_selected_drive=0;
async function prompt_for_drive()
{
    if(selected_drive>=8)
    {
        insert_file(selected_drive);
        return;
    }
    
 
    let cancel=`<div id="prompt_drive_cancel" class="close" style="position:absolute;top:0.2em;right:0.4em;cursor:pointer" onclick="show_drive_select(false)">×</div>`;
    let_drive_select_stay_open=false;
    show_drive_select=(show: any)=>{
        if(let_drive_select_stay_open)
        {
            let_drive_select_stay_open=false;
            if(!show) return;
        }

        let drive_el = document.getElementById("div_drive_select") as HTMLElement | null;
        if(!drive_el) return;
        drive_el.className = `slide-${show?"in":"out"}`;
        if(show)
        {
            // Explicit flex — jQuery .show() would inline display:block and fight CSS.
            drive_el.style.display = 'flex';
        }
        else
        {
            setTimeout(function() {
                if(!drive_el) return;
                // Only hide if still sliding out (a later show may have won).
                if(drive_el.classList.contains('slide-out'))
                {
                    drive_el.style.display = 'none';
                }
            }, 1000);
        }
    }

    if(file_slot_file_name.match(/[.](d64|g64)$/i))
    {
        let df_count=0;
        for(let i = 8; i<=9;i++)
            df_count+=Number(wasm_get_config("DRIVE_CONNECT",i));

        if(df_count<=1)
        {
            show_drive_select(false);
            insert_file(8);
        }
        else
        {
            let drv_html=
                `${cancel}
                <div id="drive_select_file" class="gc_choice_text">insert <span class="mx-2 px-2">${file_slot_file_name}</span> into</div>`;
                       
            drv_html+=`<div id="drive_select_choice">`;

            for(var dn=0;dn<df_count;dn++)
            {
                drv_html+=`<button type="button" class="btn btn-primary m-1 mb-2" style="width:20vw" onclick="insert_file(${8+dn});show_drive_select(false);">drive ${8+dn}</button>`;
            }
            drv_html+=`</div>`;
            $("#div_drive_select").html(drv_html);
            show_drive_select(true);
        }
    }
    else
    {
        show_drive_select(false);
        insert_file(0);
    }
}




var port1 = load_setting('port1', 'none');
var port2 = load_setting('port2', 'none');
if(port1 == null || port1 === '') port1 = 'none';
if(port2 == null || port2 === '') port2 = 'none';

function persist_port_settings()
{
    save_setting('port1', port1);
    save_setting('port2', port2);
}

/**
 * Last *manual* gamepad → Port assignment by stable identity.
 * Key: gamepad_identity(); value: 1 | 2.
 * Cleared when the user sets that port to None / keyboard / touch / etc.
 * Kept when a pad merely disconnects or is unavailable after refresh.
 */
var GAMEPAD_MANUAL_PORTS_KEY = 'gamepad_manual_ports';
/** Wired in DOM init so restore can call apply_port*_choice. */
var apply_port1_choice_ref: any = null;
var apply_port2_choice_ref: any = null;
/** Edge state for Start/Back → pause / settings. */
var gamepad_menu_prev: Record<string, boolean> = {};

function load_gamepad_manual_ports(): Record<string, number>
{
    var raw = load_setting(GAMEPAD_MANUAL_PORTS_KEY, null);
    if(raw == null || raw === '') return {};
    try {
        var obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if(!obj || typeof obj !== 'object') return {};
        var out: Record<string, number> = {};
        Object.keys(obj).forEach(function(k) {
            var n = Number(obj[k]);
            if(n === 1 || n === 2) out[k] = n;
        });
        return out;
    } catch (e: any) {
        return {};
    }
}

function save_gamepad_manual_ports(map: Record<string, number>)
{
    if(!map || !Object.keys(map).length)
        save_setting(GAMEPAD_MANUAL_PORTS_KEY, null);
    else
        save_setting(GAMEPAD_MANUAL_PORTS_KEY, JSON.stringify(map));
}

/** Record a user pick of this pad on Port 1 or 2. */
function remember_manual_gamepad_assignment(identity: string, port_num: number)
{
    if(!identity || (port_num !== 1 && port_num !== 2)) return;
    var map = load_gamepad_manual_ports();
    var next: Record<string, number> = {};
    Object.keys(map).forEach(function(k) {
        if(k === identity) return;
        if(map[k] === port_num) return;
        next[k] = map[k];
    });
    next[identity] = port_num;
    save_gamepad_manual_ports(next);
}

/**
 * User set this port to None or a non-gamepad device — do not restore pads
 * that were last assigned here.
 */
function revoke_manual_gamepad_assignments_for_port(port_num: number)
{
    if(port_num !== 1 && port_num !== 2) return;
    var map = load_gamepad_manual_ports();
    var next: Record<string, number> = {};
    var changed = false;
    Object.keys(map).forEach(function(k) {
        if(map[k] === port_num) { changed = true; return; }
        next[k] = map[k];
    });
    if(changed) save_gamepad_manual_ports(next);
}

/** Dropdown / manual Port change: remember gamepads, revoke otherwise. */
function note_manual_port_choice(port_num: number, chosen: any)
{
    if(is_gamepad_port(chosen))
    {
        var pads = connected_gamepads();
        for(var i = 0; i < pads.length; i++)
        {
            if(String(pads[i].index) === String(chosen))
            {
                remember_manual_gamepad_assignment(gamepad_identity(pads[i]), port_num);
                return;
            }
        }
        return;
    }
    revoke_manual_gamepad_assignments_for_port(port_num);
}

/**
 * If a connected pad was last manually assigned to a port that is still None,
 * re-select it (exclusivity via apply_port*_choice).
 */
function try_restore_gamepad_ports()
{
    var map = load_gamepad_manual_ports();
    if(!Object.keys(map).length) return;
    if(typeof apply_port1_choice_ref !== 'function' || typeof apply_port2_choice_ref !== 'function')
        return;

    var pads = connected_gamepads();
    if(!pads.length) return;

    for(var port_num = 1; port_num <= 2; port_num++)
    {
        var cur = port_num === 1 ? port1 : port2;
        if(cur != null && String(cur) !== '' && String(cur) !== 'none') continue;

        for(var p = 0; p < pads.length; p++)
        {
            var gp = pads[p];
            var id = gamepad_identity(gp);
            if(map[id] !== port_num) continue;
            var other = port_num === 1 ? port2 : port1;
            if(is_gamepad_port(other) && String(other) === String(gp.index)) continue;
            if(port_num === 1)
                apply_port1_choice_ref(String(gp.index), { requestLock: false });
            else
                apply_port2_choice_ref(String(gp.index), { requestLock: false });
            break;
        }
    }
}

function toggle_pause_settings_from_gamepad()
{
    try { $('#navbar').collapse('toggle'); } catch (e: any) {}
}

/**
 * Edge-trigger Start or Back → same path as the pause / settings control.
 * Also attempts pad→port restore after Chrome activates a pad on first press.
 */
function poll_gamepad_menu_and_restore()
{
    try { try_restore_gamepad_ports(); } catch (e: any) {}

    var pads = connected_gamepads();
    var alive: Record<string, boolean> = {};
    var opened = false;
    for(var i = 0; i < pads.length; i++)
    {
        var gp = pads[i];
        var key = gamepad_live_key(gp);
        alive[key] = true;
        var pressed = gamepad_menu_button_pressed(gp);
        var was = !!gamepad_menu_prev[key];
        gamepad_menu_prev[key] = pressed;
        if(pressed && !was && !opened)
        {
            opened = true;
            toggle_pause_settings_from_gamepad();
        }
    }
    Object.keys(gamepad_menu_prev).forEach(function(k) {
        if(!alive[k]) delete gamepad_menu_prev[k];
    });
}

/** Last media library id staged into file_slot (Devices / Media insert). */
pending_media_file_id = null;
device_mounts_restored = false;
/** True while boot remount from localStorage prefs is in flight. */
device_mount_restore_active = false;
/**
 * Slots the user has mounted this session. Boot remount must not call
 * wasm_loadfile on these — Drive::insertDisk silently ignores a second
 * insert while diskToInsert is set, which left the UI showing the new name
 * while the emulator kept the remounted disk.
 */
device_mount_user_claimed = Object.create(null);

function claim_device_mount_slot(slot: any)
{
    if(slot) device_mount_user_claimed[String(slot)] = true;
}

function device_mount_slot_claimed(slot: any)
{
    return !!device_mount_user_claimed[String(slot)];
}

function device_slot_for_media(drive: any, name: any)
{
    var n = String(name || '');
    if(drive >= 8 && n.match(/[.](d64|g64)$/i)) return 'disk' + drive;
    if(n.match(/[.](tap|t64)$/i)) return 'tape';
    if(n.match(/[.]crt$/i)) return 'cart';
    if(drive >= 8) return 'disk' + drive;
    return null;
}

async function wait_ms(ms: any)
{
    await new Promise(function(resolve: any){ setTimeout(resolve, ms); });
}

/** Wait out boot remount so a user insert is not dropped on diskToInsert. */
async function wait_for_device_mount_restore_idle(timeout_ms: any = 10000)
{
    var start = Date.now();
    while(device_mount_restore_active && (Date.now() - start) < timeout_ms)
        await wait_ms(50);
}

async function wait_for_disk_mounted(drive: any, timeout_ms: any = 5000)
{
    var start = Date.now();
    while((Date.now() - start) < timeout_ms)
    {
        try {
            if(typeof wasm_has_disk === 'function' && wasm_has_disk('drive' + drive))
                return true;
        } catch (e: any) {}
        await wait_ms(50);
    }
    return false;
}

function persist_device_mount(slot: any, media_id: any)
{
    if(media_id == null || media_id === '')
        save_setting('device_mount_' + slot, null);
    else
        save_setting('device_mount_' + slot, String(media_id));
}

function remember_device_mount(slot: any)
{
    claim_device_mount_slot(slot);
    if(pending_media_file_id != null && pending_media_file_id !== '')
    {
        persist_device_mount(slot, pending_media_file_id);
        return;
    }
    var name = file_slot_file_name;
    if(!name) return;
    try {
        find_media_file_by_name(name).then(function(row: any) {
            if(row && row.id != null) persist_device_mount(slot, row.id);
        }).catch(function(err: any) { console.error(err); });
    } catch (e: any) {
        console.error(e);
    }
}

async function remount_device_media(the_id: any, drive: any)
{
    var record: any = await get_media_file_per_id(the_id);
    if(!record || !record.data)
        throw new Error('media file missing id=' + the_id);
    var bytes = record.data instanceof Uint8Array
        ? record.data
        : new Uint8Array(record.data);
    var name = String(record.name || '');
    if(!name) throw new Error('media file has no name id=' + the_id);

    var slot = device_slot_for_media(drive, name);
    // User already mounted this slot while we were reading IDB — do not stomp.
    if(slot && device_mount_slot_claimed(slot)) return;

    // Mount only — no reset / LOAD / RUN. Avoid insert_file (async file_slot races).
    wasm_loadfile(name, bytes, bytes.byteLength, drive);

    // Re-check: user insert may have claimed during loadfile / animation arming.
    if(slot && device_mount_slot_claimed(slot)) return;

    if(drive >= 8 && name.match(/[.](d64|g64)$/i))
    {
        drive_disk_names[drive] = name;
        drive_disk_bytes[drive] = bytes.slice(0);
    }
    else if(name.match(/[.](tap|t64)$/i))
    {
        tape_device_name = name;
        tape_device_bytes = bytes.slice(0);
    }
    else if(name.match(/[.]crt$/i))
    {
        cart_device_name = name;
        cart_device_bytes = bytes.slice(0);
    }
}

async function restore_device_mounts()
{
    if(device_mounts_restored) return;
    device_mounts_restored = true;
    device_mount_restore_active = true;

    var mounts = [
        { slot: 'disk8', drive: 8 },
        { slot: 'disk9', drive: 9 },
        { slot: 'tape', drive: 0 },
        { slot: 'cart', drive: 0 }
    ];
    try {
        for(var i = 0; i < mounts.length; i++)
        {
            var m = mounts[i];
            if(device_mount_slot_claimed(m.slot)) continue;
            if(m.slot === 'disk9')
            {
                try {
                    if(typeof media_drive9_available === 'function' && !media_drive9_available())
                        continue;
                } catch (e: any) {}
            }
            var id = load_setting('device_mount_' + m.slot, '');
            if(!id) continue;
            try {
                await remount_device_media(id, m.drive);
                if(device_mount_slot_claimed(m.slot)) continue;
                // Finish the async disk-change animation before the next slot /
                // before clearing restore_active — otherwise a user insert hits
                // Drive::insertDisk while diskToInsert is set and is dropped.
                if(m.drive >= 8)
                    await wait_for_disk_mounted(m.drive);
                else
                    await wait_ms(400);
            } catch (e: any) {
                console.error('restore device mount ' + m.slot, e);
                persist_device_mount(m.slot, null);
            }
        }
    } finally {
        device_mount_restore_active = false;
    }
    try { refresh_disk_drive_rows(); } catch (e: any) {}
}

/**
 * After .vc64 / snapshot restore: System → Port 1/2 + Devices must follow the
 * emulator (embedded media, drive connect), not remounted localStorage prefs.
 * Also blocks a later restore_device_mounts() from stomping snapshot media.
 * Display names are JS-only (not in the .vc64 blob); restore from
 * pending_state_media_names when the host armed them at save/load time.
 * reapply_port_choices is wired once apply_port*_choice exists.
 */
reapply_port_choices = null;

function sync_ui_after_state_load()
{
    // Snapshot owns mounted media — never remount library prefs on top.
    device_mounts_restored = true;

    var names = pending_state_media_names;
    pending_state_media_names = null;

    // Bytes are not side-car'd with snapshots; export uses wasm after restore.
    drive_disk_bytes[8] = null;
    drive_disk_bytes[9] = null;
    tape_device_bytes = null;
    cart_device_bytes = null;

    if(names)
    {
        drive_disk_names[8] = names.disk8 || '';
        drive_disk_names[9] = names.disk9 || '';
        tape_device_name = names.tape || '';
        cart_device_name = names.cart || '';
    }
    else
    {
        drive_disk_names[8] = '';
        drive_disk_names[9] = '';
        tape_device_name = '';
        cart_device_name = '';

        // Raw .vc64 with no host metadata: best-effort cart type string.
        try {
            if(typeof wasm_expansion_port_info === 'function' && wasm_expansion_port_info())
            {
                var traits = JSON.parse(wasm_rom_info());
                if(traits && traits.crt && String(traits.crt).toLowerCase() !== 'none')
                    cart_device_name = String(traits.crt);
            }
        } catch (e: any) {}
    }

    persist_device_mount('disk8', null);
    persist_device_mount('disk9', null);
    persist_device_mount('tape', null);
    persist_device_mount('cart', null);

    try {
        if(typeof show_drive_config === 'function') show_drive_config();
    } catch (e: any) {}

    try { refresh_disk_drive_rows(); } catch (e: any) {}

    // ControlPort.device is not in the snapshot; re-apply live Port 1/2 bindings
    // so mouse/joystick attach again and dropdown labels stay in sync.
    try {
        if(typeof reapply_port_choices === 'function')
            reapply_port_choices();
        else
        {
            sync_port_dropdown(1, port1);
            sync_port_dropdown(2, port2);
        }
    } catch (e: any) { console.error(e); }

    // Snapshots store C64 warpMode. Hidden resume and Home restores can put
    // WARP_NEVER back while the Warp during disk load switch is still on.
    // Keep Max speed (WARP_ALWAYS); otherwise follow the live host setting.
    try {
        if(typeof wasm_set_warp === 'function' && typeof wasm_get_config === 'function')
        {
            var warp_mode_now = wasm_get_config("OPT_C64_WARP_MODE");
            if(warp_mode_now !== 2)
            {
                var use_warp_now = false;
                try {
                    if(typeof load_setting === 'function')
                        use_warp_now = !!load_setting('use_warp', false);
                    else if(typeof warp_switch !== 'undefined' && warp_switch)
                        use_warp_now = !!warp_switch.prop('checked');
                } catch (_warpPref: any) {}
                wasm_set_warp(use_warp_now ? 1 : 0);
            }
            if(typeof sync_max_speed_switch === 'function')
                sync_max_speed_switch();
        }
    } catch (e: any) { console.error(e); }

    // Snapshots also store VIC, SID, run-ahead, expansion, firmware, drive
    // connect, and similar host preferences. Hidden resume on reload restores
    // that blob after boot has already applied localStorage, which would
    // otherwise put the old machine values back while the settings panel still
    // showed the live choices.
    try { reapply_live_host_settings(); } catch (e: any) { console.error(e); }
}

function expansion_cart_is_host_ram(crt: any): boolean
{
    var title = String(crt == null ? '' : crt);
    if(!title || title === '(null)0' || title === '0')
        return true;
    if(title.indexOf('REU') === 0)
        return true;
    if(title.toLowerCase().indexOf('georam') === 0)
        return true;
    return false;
}

function reapply_live_host_settings()
{
    try {
        if(typeof set_vic_rev === 'function' && typeof load_setting === 'function')
            set_vic_rev(load_setting('vic_rev', 'PAL 50Hz 6569 R3'));
    } catch (e: any) { console.error(e); }
    try {
        if(typeof set_sid_model === 'function' && typeof load_setting === 'function')
            set_sid_model(load_setting('sid_model', '8580'));
    } catch (e: any) { console.error(e); }
    try {
        if(typeof set_sid_engine === 'function' && typeof load_setting === 'function')
            set_sid_engine(load_setting('sid_engine', 'ReSID fast'));
    } catch (e: any) { console.error(e); }
    try {
        if(typeof set_2nd_sid === 'function' && typeof load_setting === 'function')
            set_2nd_sid(load_setting('second_sid', 'disabled'));
    } catch (e: any) { console.error(e); }
    try {
        if(typeof set_run_ahead === 'function' && typeof load_setting === 'function')
            set_run_ahead(load_setting('run_ahead', '0 frame'));
    } catch (e: any) { console.error(e); }
    try {
        if(typeof set_speed === 'function' && typeof load_setting === 'function')
            set_speed(load_setting('frame_sync', '100%'));
    } catch (e: any) { console.error(e); }
    try {
        if(typeof wasm_configure === 'function' && typeof load_setting === 'function')
        {
            wasm_configure('OPT_DRV_POWER_SAVE', load_setting('OPT_DRV_POWER_SAVE', true) ? 1 : 0);
            wasm_configure('OPT_VIC_POWER_SAVE', load_setting('OPT_VIC_POWER_SAVE', true) ? 1 : 0);
            wasm_configure('OPT_SID_POWER_SAVE', load_setting('OPT_SID_POWER_SAVE', true) ? 1 : 0);
        }
    } catch (e: any) { console.error(e); }
    try {
        if(typeof wasm_set_borderless === 'function' && typeof load_setting === 'function')
            wasm_set_borderless(!!load_setting('borderless', false));
    } catch (e: any) { console.error(e); }
    try {
        if(typeof set_expansion_ram === 'function' && typeof load_setting === 'function'
            && typeof wasm_rom_info === 'function')
        {
            var crt = '';
            try { crt = JSON.parse(wasm_rom_info()).crt; } catch (_crt: any) {}
            // Leave a game cartridge from the snapshot alone. Host REU/GeoRAM
            // (or an empty port) follows the live RAM expansion setting.
            if(expansion_cart_is_host_ram(crt))
                set_expansion_ram(load_setting('expansion_ram', 'none'));
        }
    } catch (e: any) { console.error(e); }
    // Hidden resume can restore a snapshot taken before the 1541 ROM was
    // installed or before Connected drives was set to Two. Put the stored
    // firmware back into the core, then follow the live drive-count pref.
    try {
        if(typeof load_roms === 'function')
            load_roms(true);
    } catch (e: any) { console.error(e); }
    try {
        if(typeof set_floppy_drive_count === 'function' && typeof load_setting === 'function')
            set_floppy_drive_count(load_setting('floppy_drive_count', '1'));
    } catch (e: any) { console.error(e); }
}

joystick_keydown_map = {
    'ArrowUp':'PULL_UP',
    'ArrowDown':'PULL_DOWN',
    'ArrowLeft':'PULL_LEFT',
    'ArrowRight':'PULL_RIGHT',
    'Space':'PRESS_FIRE'
}
joystick_keyup_map = {
    'ArrowUp':'RELEASE_Y',
    'ArrowDown':'RELEASE_Y',
    'ArrowLeft':'RELEASE_X',
    'ArrowRight':'RELEASE_X',
    'Space':'RELEASE_FIRE'
}
joystick_wasd_keydown_map = {
    'KeyW':'PULL_UP',
    'KeyS':'PULL_DOWN',
    'KeyA':'PULL_LEFT',
    'KeyD':'PULL_RIGHT',
    'Space':'PRESS_FIRE'
}
joystick_wasd_keyup_map = {
    'KeyW':'RELEASE_Y',
    'KeyS':'RELEASE_Y',
    'KeyA':'RELEASE_X',
    'KeyD':'RELEASE_X',
    'Space':'RELEASE_FIRE'
}

function is_keyboard_joystick_port(value: any)
{
    return value == 'keys' || value == 'wasd';
}

function keyboard_joystick_binding()
{
    if(port1 == 'keys' || port1 == 'wasd')
        return { port_id: '1', mode: port1 };
    if(port2 == 'keys' || port2 == 'wasd')
        return { port_id: '2', mode: port2 };
    return null;
}

function keyboard_joystick_maps(mode: any)
{
    if(mode == 'wasd')
        return { down: joystick_wasd_keydown_map, up: joystick_wasd_keyup_map };
    return { down: joystick_keydown_map, up: joystick_keyup_map };
}

/** Fixed Port 1/2 labels (menu text + button value). */
var PORT_MODE_LABELS: Record<string, string> = {
    none: 'None',
    keys: 'Arrow keys, space',
    wasd: 'WASD keys, space',
    touch: 'Touch joystick',
    'mouse touchpad': 'Touch mouse',
    mouse: 'Mouse',
};

function match_media_safe(query: string): boolean
{
    try {
        return !!(window.matchMedia && window.matchMedia(query).matches);
    } catch (_e) {
        return false;
    }
}

function is_ios_like_device(): boolean
{
    var ua = navigator.userAgent || '';
    if(/iPhone|iPad|iPod/i.test(ua)) return true;
    // iPadOS 13+ may report as MacIntel with touch points.
    if(navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1)
        return true;
    return false;
}

function device_has_touch(): boolean
{
    if((navigator.maxTouchPoints || 0) > 0) return true;
    if('ontouchstart' in window) return true;
    if(match_media_safe('(pointer: coarse)') || match_media_safe('(any-pointer: coarse)'))
        return true;
    return false;
}

function device_has_physical_keyboard(): boolean
{
    // iPhone / iPad (and similar) — no built-in physical keyboard.
    if(is_ios_like_device()) return false;
    // Touch-primary phone/tablet: coarse pointer, no hover, no fine pointer.
    var touch_primary =
        device_has_touch() &&
        match_media_safe('(hover: none)') &&
        !match_media_safe('(hover: hover)') &&
        match_media_safe('(pointer: coarse)') &&
        !match_media_safe('(pointer: fine)');
    if(touch_primary) return false;
    return true;
}

function device_has_mouse(): boolean
{
    if(match_media_safe('(pointer: fine)') || match_media_safe('(any-pointer: fine)'))
        return true;
    if(is_ios_like_device()) return false;
    // Desktop without touch almost always has a mouse/trackpad.
    if(!device_has_touch()) return true;
    return match_media_safe('(hover: hover)');
}

function port_mode_available(value: any): boolean
{
    var v = value == null ? 'none' : String(value);
    if(v === '' || v === 'none') return true;
    if(v === 'keys' || v === 'wasd') return device_has_physical_keyboard();
    if(v === 'touch' || v.indexOf('mouse touch') === 0) return device_has_touch();
    if(v === 'mouse') return device_has_mouse();
    // Connected gamepad indices and other dynamic entries stay available.
    return true;
}

function clamp_port_mode(value: any): string
{
    if(value == null || value === '') return 'none';
    return port_mode_available(value) ? String(value) : 'none';
}

/** Hide Port 1/2 options the current device cannot use; clamp persisted values. */
function apply_port_capability_filter()
{
    var show_keyboard = device_has_physical_keyboard();
    var show_touch = device_has_touch();
    var show_mouse = device_has_mouse();
    ['choose_port1', 'choose_port2'].forEach(function(menu_id) {
        var menu = document.getElementById(menu_id);
        if(!menu) return;
        var items = menu.querySelectorAll('a.dropdown-item:not(.sd-dropdown-cancel)');
        for(var i = 0; i < items.length; i++)
        {
            var el = items[i] as HTMLElement;
            var v = el.getAttribute('data-value') || '';
            var show = true;
            if(v === 'keys' || v === 'wasd') show = show_keyboard;
            else if(v === 'touch' || v.indexOf('mouse touch') === 0) show = show_touch;
            else if(v === 'mouse') show = show_mouse;
            // Gamepad rows are shown/hidden by sync_gamepad_port_menus.
            else if(is_gamepad_port(v)) show = true;
            el.hidden = !show;
            el.style.display = show ? '' : 'none';
        }
    });
    var next1 = clamp_port_mode(port1);
    var next2 = clamp_port_mode(port2);
    var changed = false;
    if(next1 !== String(port1)) { port1 = next1; changed = true; }
    if(next2 !== String(port2)) { port2 = next2; changed = true; }
    if(changed) persist_port_settings();
}

function find_port_menu_item(menu: HTMLElement, value: string): HTMLElement | null
{
    var items = menu.querySelectorAll('a.dropdown-item:not(.sd-dropdown-cancel)');
    for(var i = 0; i < items.length; i++)
    {
        var el = items[i] as HTMLElement;
        if(el.getAttribute('data-value') === value) return el;
    }
    return null;
}

/**
 * Keep Port 1/2 menus in sync with connected Web Gamepads.
 * Every connected pad appears in both menus; selecting the same pad on both
 * ports is prevented in apply_port*_choice (the other port falls back to None).
 */
function sync_gamepad_port_menus()
{
    prune_gamepad_axis_live();
    var pads = connected_gamepads();
    var live = new Set(pads.map(function(gp) { return String(gp.index); }));

    ['choose_port1', 'choose_port2'].forEach(function(menu_id) {
        var menu = document.getElementById(menu_id);
        if(!menu) return;
        var host = sd_dropdown_items_host(menu);

        // Drop stale gamepad rows.
        var items = menu.querySelectorAll('a.dropdown-item:not(.sd-dropdown-cancel)');
        for(var i = 0; i < items.length; i++)
        {
            var el = items[i] as HTMLElement;
            var v = el.getAttribute('data-value') || '';
            if(is_gamepad_port(v) && !live.has(v)) el.remove();
        }

        // Ensure each connected pad is listed (same set on both ports).
        for(var p = 0; p < pads.length; p++)
        {
            var gp = pads[p];
            var value = String(gp.index);
            var existing = find_port_menu_item(menu, value);
            var label = gamepad_port_label(gp);
            if(existing)
            {
                if(existing.textContent !== label) existing.textContent = label;
            }
            else
            {
                var item = document.createElement('a');
                item.className = 'dropdown-item';
                item.href = '#';
                item.setAttribute('data-value', value);
                item.appendChild(document.createTextNode(label));
                host.appendChild(item);
            }
        }
    });

    // If a saved gamepad index is gone, clear that port (keep manual identity map
    // so reconnect can restore when the port is still None).
    var changed = false;
    if(is_gamepad_port(port1) && !live.has(String(port1)))
    {
        port1 = 'none';
        sync_port_dropdown(1, port1);
        changed = true;
    }
    if(is_gamepad_port(port2) && !live.has(String(port2)))
    {
        port2 = 'none';
        sync_port_dropdown(2, port2);
        changed = true;
    }
    if(changed) persist_port_settings();
    else
    {
        if(is_gamepad_port(port1)) sync_port_dropdown(1, port1);
        if(is_gamepad_port(port2)) sync_port_dropdown(2, port2);
    }
    try { try_restore_gamepad_ports(); } catch (e: any) {}
}

function port_dropdown_label(port_num: any, value: any)
{
    var key = String(value);
    var label = PORT_MODE_LABELS[key] || key;
    let menu = document.getElementById('choose_port' + port_num);
    if(menu)
    {
        let items = menu.querySelectorAll('a.dropdown-item');
        for(let i = 0; i < items.length; i++)
        {
            if((items[i] as HTMLElement).getAttribute('data-value') === key)
            {
                label = items[i].textContent || label;
                break;
            }
        }
    }
    return label;
}

function sync_port_dropdown(port_num: any, value: any)
{
    let btn = document.getElementById('button_port' + port_num);
    if(btn)
        btn.textContent = port_dropdown_label(port_num, value);
}

/** Append target for live sd-dropdown items (body wrapper when chrome is present). */
function sd_dropdown_items_host(menu: HTMLElement): HTMLElement
{
    return (menu.querySelector('.sd-dropdown-menu-body') as HTMLElement) || menu;
}

/** Three-dot action sheets (Devices / Recent / Snapshots / Versions) — not value pickers. */
function sd_dropdown_is_action_menu(toggle: HTMLElement): boolean
{
    return toggle.classList.contains('sd-device-more')
        || toggle.classList.contains('sd-media-more')
        || toggle.classList.contains('sd-snap-more')
        || toggle.classList.contains('sd-version-more');
}

function sd_dropdown_clear_selected(menu: HTMLElement)
{
    var marked = menu.querySelectorAll('.sd-selected, [aria-selected="true"]');
    for(var i = 0; i < marked.length; i++)
    {
        var el = marked[i] as HTMLElement;
        el.classList.remove('sd-selected');
        el.removeAttribute('aria-selected');
    }
}

/**
 * Mark the row that matches the toggle's current value (data-value, else label text).
 * Skips action menus. Returns the selected item for focus, or null.
 */
function sd_dropdown_mark_current_value(menu: HTMLElement, toggle: HTMLElement): HTMLElement | null
{
    sd_dropdown_clear_selected(menu);
    if(sd_dropdown_is_action_menu(toggle)) return null;

    var currentValue = toggle.getAttribute('data-value');
    var currentLabel = (toggle.textContent || '').trim();
    var items = menu.querySelectorAll(
        'a.dropdown-item:not(.sd-dropdown-cancel), button.dropdown-item:not(.sd-dropdown-cancel)'
    );
    var selected: HTMLElement | null = null;

    if(currentValue != null && currentValue !== '')
    {
        for(var i = 0; i < items.length; i++)
        {
            var el = items[i] as HTMLElement;
            if(el.hidden || el.style.display === 'none') continue;
            if(el.getAttribute('data-value') === currentValue)
            {
                selected = el;
                break;
            }
        }
    }
    if(!selected && currentLabel)
    {
        for(var j = 0; j < items.length; j++)
        {
            var el2 = items[j] as HTMLElement;
            if(el2.hidden || el2.style.display === 'none') continue;
            if((el2.textContent || '').trim() === currentLabel)
            {
                selected = el2;
                break;
            }
        }
    }
    if(selected)
    {
        selected.classList.add('sd-selected');
        selected.setAttribute('aria-selected', 'true');
    }
    return selected;
}

/**
 * Park host for open pickers + shim. Must be outside #navbar: iOS Safari traps
 * position:fixed inside a fixed overflow:hidden ancestor (dark shroud, dead hits).
 */
function sd_dropdown_host(): HTMLElement
{
    return document.body;
}

/** Menus reparented to body while open (escape #navbar overflow / hidden panels). */
const sd_dropdown_menu_home = new WeakMap<HTMLElement, HTMLElement>();

/** Direct-child lookup without :scope (WebKit / older Safari querySelector quirks). */
function sd_direct_child_by_class(parent: Element, className: string): HTMLElement | null
{
    for(let i = 0; i < parent.children.length; i++)
    {
        let el = parent.children[i] as HTMLElement;
        if(el.classList && el.classList.contains(className)) return el;
    }
    return null;
}

function sd_dropdown_toggle_in(dropdown: Element): HTMLElement | null
{
    for(let i = 0; i < dropdown.children.length; i++)
    {
        let el = dropdown.children[i] as HTMLElement;
        if(el.tagName === 'BUTTON' && el.classList.contains('sd-dropdown'))
            return el;
    }
    return dropdown.querySelector('button.sd-dropdown') as HTMLElement | null;
}

function sd_dropdown_menu_in(dropdown: Element): HTMLElement | null
{
    return sd_direct_child_by_class(dropdown, 'dropdown-menu');
}

function sd_dropdown_park_menu(menu: HTMLElement)
{
    if(menu.parentElement === sd_dropdown_host()) return;
    if(menu.parentElement) sd_dropdown_menu_home.set(menu, menu.parentElement);
    sd_dropdown_host().appendChild(menu);
}

function sd_dropdown_restore_menu(menu: HTMLElement)
{
    let home = sd_dropdown_menu_home.get(menu);
    if(home && menu.parentElement !== home) home.appendChild(menu);
    sd_dropdown_menu_home.delete(menu);
}

/** Strip Popper / Bootstrap inline placement so centred CSS wins on every engine. */
function sd_dropdown_clear_placement(menu: HTMLElement)
{
    menu.style.removeProperty('position');
    menu.style.removeProperty('top');
    menu.style.removeProperty('left');
    menu.style.removeProperty('right');
    menu.style.removeProperty('bottom');
    menu.style.removeProperty('transform');
    menu.style.removeProperty('-webkit-transform');
    menu.style.removeProperty('will-change');
    menu.removeAttribute('x-placement');
}

function sd_dropdown_kill_popper(toggle: HTMLElement)
{
    try
    {
        let inst = $(toggle).data('bs.dropdown');
        if(inst && inst._popper)
        {
            try { inst._popper.destroy(); } catch (_e) {}
            inst._popper = null;
        }
        // Force static display even if an earlier instance cached "dynamic".
        if(inst && inst._config) inst._config.display = 'static';
    }
    catch (_e2) {}
    toggle.setAttribute('data-display', 'static');
    try { $(toggle).removeData('display'); } catch (_e3) {}
}

function sd_dropdown_menu_for_toggle(toggle: HTMLElement): HTMLElement | null
{
    if(toggle.id)
    {
        let byLabel = document.querySelector(
            '.dropdown-menu[aria-labelledby="' + toggle.id + '"]'
        ) as HTMLElement | null;
        if(byLabel) return byLabel;
    }
    let parentMenu = toggle.parentElement &&
        sd_dropdown_menu_in(toggle.parentElement);
    if(parentMenu) return parentMenu;
    let open = document.querySelector('.dropdown-menu.sd-dropdown-menu-centered.show');
    return open as HTMLElement | null;
}

function ensure_sd_dropdown_shim(): HTMLElement
{
    let shim = document.getElementById('sd-dropdown-shim');
    // Migrate older <button> shim — iOS full-screen buttons steal/mis-route taps.
    if(shim && shim.tagName === 'BUTTON')
    {
        shim.remove();
        shim = null as any;
    }
    if(shim)
    {
        // Move off #navbar onto body if a prior build parked it there.
        if(shim.parentElement !== sd_dropdown_host())
            sd_dropdown_host().appendChild(shim);
        return shim;
    }
    shim = document.createElement('div');
    shim.id = 'sd-dropdown-shim';
    shim.setAttribute('role', 'button');
    shim.setAttribute('aria-label', 'Dismiss');
    shim.tabIndex = -1;
    // Body host — above #navbar so iOS can hit the shroud and the centred menu.
    sd_dropdown_host().appendChild(shim);
    let dismiss = function(e: any) {
        e.preventDefault();
        e.stopPropagation();
        hide_open_sd_dropdowns();
    };
    shim.addEventListener('click', dismiss);
    return shim;
}

function set_sd_dropdown_open(open: boolean)
{
    document.body.classList.toggle('sd-dropdown-open', open);
    document.getElementById('navbar')?.classList.toggle('sd-dropdown-open', open);
}

function hide_open_sd_dropdowns()
{
    // Collect first — Bootstrap hide / restore mutates the tree mid-loop.
    let toggles = Array.prototype.slice.call(
        document.querySelectorAll('.sd-dropdown[aria-expanded="true"], .dropdown.show > .sd-dropdown')
    ) as HTMLElement[];
    toggles.forEach(function(toggle: any) {
        let menu = sd_dropdown_menu_for_toggle(toggle);
        try { $(toggle).dropdown('hide'); } catch (err: any) {}
        toggle.setAttribute('aria-expanded', 'false');
        let drop = toggle.closest ? toggle.closest('.dropdown') : null;
        if(drop) drop.classList.remove('show');
        if(menu)
        {
            menu.classList.remove('show');
            sd_dropdown_restore_menu(menu);
        }
    });
    // Orphan parked menus (Bootstrap hide no-op when .show already cleared).
    document.querySelectorAll(
        'body > .dropdown-menu.sd-dropdown-menu-centered, #navbar > .dropdown-menu.sd-dropdown-menu-centered'
    ).forEach(function(menu: any) {
        menu.classList.remove('show');
        sd_dropdown_restore_menu(menu);
    });
    // Cancel/shim dismiss must drop the overlay even if Bootstrap leave aria-expanded briefly.
    set_sd_dropdown_open(false);
}

function ensure_sd_dropdown_chrome(menu: HTMLElement)
{
    menu.classList.add('sd-dropdown-menu-centered');
    let body = sd_direct_child_by_class(menu, 'sd-dropdown-menu-body');
    if(!body)
    {
        body = document.createElement('div');
        body.className = 'sd-dropdown-menu-body';
        let move: ChildNode[] = [];
        for(let i = 0; i < menu.childNodes.length; i++)
        {
            let node = menu.childNodes[i];
            if(node.nodeType === 1)
            {
                let el = node as HTMLElement;
                if(el.classList.contains('sd-dropdown-menu-body') ||
                   el.classList.contains('sd-dropdown-cancel-sep') ||
                   el.classList.contains('sd-dropdown-cancel'))
                    continue;
            }
            move.push(node);
        }
        for(let i = 0; i < move.length; i++) body.appendChild(move[i]);
        menu.insertBefore(body, menu.firstChild);
    }
    else
    {
        // Live appends (e.g. gamepads) may land after Cancel — fold them into the body.
        let stray: Element[] = [];
        for(let i = 0; i < menu.children.length; i++)
        {
            let el = menu.children[i] as HTMLElement;
            if(el === body) continue;
            if(el.classList.contains('sd-dropdown-cancel-sep') ||
               el.classList.contains('sd-dropdown-cancel'))
                continue;
            stray.push(el);
        }
        for(let i = 0; i < stray.length; i++) body.appendChild(stray[i]);
    }

    let sep = sd_direct_child_by_class(menu, 'sd-dropdown-cancel-sep');
    let cancel = sd_direct_child_by_class(menu, 'sd-dropdown-cancel') as HTMLAnchorElement | null;
    if(!sep)
    {
        sep = document.createElement('div');
        sep.className = 'dropdown-divider sd-dropdown-cancel-sep';
        sep.setAttribute('role', 'separator');
    }
    if(!cancel)
    {
        cancel = document.createElement('a');
        cancel.className = 'dropdown-item sd-dropdown-cancel';
        cancel.href = '#';
        cancel.textContent = 'Cancel';
        cancel.addEventListener('click', function(e: any) {
            e.preventDefault();
            e.stopPropagation();
            hide_open_sd_dropdowns();
        });
    }
    menu.appendChild(sep);
    menu.appendChild(cancel);

    // Parked menus sit outside .dropdown, so Bootstrap's document clearMenus treats
    // item taps as "outside" and can race the row handlers. Stop the bubble here;
    // real rows still run (this is the menu host) and we hide after a pick.
    if(!(menu as any)._sd_dropdown_park_clicks)
    {
        (menu as any)._sd_dropdown_park_clicks = true;
        menu.addEventListener('click', function(e: any) {
            e.stopPropagation();
            let t = e.target as Element | null;
            if(!t || !t.closest) return;
            let item = t.closest('a.dropdown-item, button.dropdown-item') as HTMLElement | null;
            if(!item || item.classList.contains('sd-dropdown-cancel')) return;
            // Let jQuery delegated handlers on this menu run first, then dismiss.
            setTimeout(function() { hide_open_sd_dropdowns(); }, 0);
        });
    }
}

let sd_dropdown_menus_bound = false;
function bind_sd_dropdown_menus()
{
    if(sd_dropdown_menus_bound) return;
    sd_dropdown_menus_bound = true;
    ensure_sd_dropdown_shim();

    document.querySelectorAll('button.sd-dropdown[data-toggle="dropdown"]').forEach(function(toggle: any) {
        sd_dropdown_kill_popper(toggle);
    });

    // Capture before Bootstrap's document keydown.bs.dropdown.data-api (ArrowUp/Down
    // on .dropdown-menu). Without this, Bootstrap steps once and our bubble handler
    // steps again → every other option is skipped. Left/Right are fine (Bootstrap
    // only watches 38|40|27).
    document.addEventListener('keydown', function(e: any) {
        if(e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        if(typeof is_settings_menu_open === 'function' && !is_settings_menu_open()) return;
        let open = document.querySelector('.dropdown-menu.sd-dropdown-menu-centered.show');
        if(!open) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if(typeof handle_settings_keydown !== 'function') return;
        // Move via the same focus helper settings nav uses (zone locked to dropdown).
        try {
            let items: HTMLElement[] = [];
            open.querySelectorAll('a.dropdown-item, button.dropdown-item').forEach(function(el: any) {
                if(el.disabled || el.getAttribute('aria-disabled') === 'true') return;
                if(el.hidden || el.style.display === 'none') return;
                let style = window.getComputedStyle(el);
                if(style.display === 'none' || style.visibility === 'hidden') return;
                let r = el.getBoundingClientRect();
                if(r.width <= 0 || r.height <= 0) return;
                items.push(el);
            });
            if(items.length === 0) return;
            let active = document.activeElement as HTMLElement | null;
            let idx = active ? items.indexOf(active) : -1;
            if(idx < 0) idx = e.key === 'ArrowDown' ? -1 : 0;
            let next = (idx + (e.key === 'ArrowDown' ? 1 : -1) + items.length * 8) % items.length;
            let el = items[next];
            try { el.focus({preventScroll: true}); } catch (_e) { try { el.focus(); } catch (_e2) {} }
            try { el.scrollIntoView({block: 'nearest', inline: 'nearest'}); } catch (_e3) {}
        } catch (_err) {}
    }, true);

    $(document).on('show.bs.dropdown', '.dropdown', function(this: HTMLElement) {
        let toggle = sd_dropdown_toggle_in(this);
        if(!toggle) return;
        // Prefer direct child; if already body-parked (restore raced), resolve via toggle.
        let menu = sd_dropdown_menu_in(this) || sd_dropdown_menu_for_toggle(toggle);
        if(!menu) return;
        if(toggle.id === 'button_port1' || toggle.id === 'button_port2')
        {
            try { sync_gamepad_port_menus(); } catch (e: any) {}
        }
        sd_dropdown_kill_popper(toggle);
        ensure_sd_dropdown_chrome(menu);
        ensure_sd_dropdown_shim();
        // Park on document.body (not #navbar): iOS traps position:fixed inside
        // #navbar's overflow:hidden; body park keeps the centred picker hittable.
        // Do not unlock .sd-content overflow (that reset scrollTop).
        sd_dropdown_park_menu(menu);
        sd_dropdown_clear_placement(menu);
        set_sd_dropdown_open(true);
        // Mark current value before paint so value menus do not flash the first row.
        sd_dropdown_mark_current_value(menu, toggle);
    });

    $(document).on('shown.bs.dropdown', '.dropdown', function(this: HTMLElement) {
        let toggle = sd_dropdown_toggle_in(this);
        if(!toggle) return;
        // Menu may already be parked on body (no longer a child of .dropdown).
        let menu = sd_dropdown_menu_for_toggle(toggle);
        if(!menu) return;
        // Re-assert custom chrome after Bootstrap/Popper touch the menu.
        sd_dropdown_kill_popper(toggle);
        ensure_sd_dropdown_chrome(menu);
        sd_dropdown_park_menu(menu);
        sd_dropdown_clear_placement(menu);
        set_sd_dropdown_open(true);
        // Re-mark in case live items changed between show and shown.
        let selected = sd_dropdown_mark_current_value(menu, toggle);
        // Touch: programmatic focus after open suppresses the next tap on items.
        // Use pointer:coarse — MacBooks report maxTouchPoints > 0 for the trackpad.
        // Also treat iOS-like UAs as coarse even when matchMedia lies in desktop DevTools.
        let coarse = false;
        try { coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); } catch (e0: any) {}
        if(!coarse && is_ios_like_device()) coarse = true;
        if(coarse)
        {
            if(selected) {
                try { selected.scrollIntoView({block: 'nearest'}); } catch (e1: any) {}
            }
            return;
        }
        let focus_el = selected as HTMLElement | null;
        if(!focus_el)
        {
            // Action menus / unmatched: land on first actionable row (not Cancel).
            let candidates = menu.querySelectorAll(
                'a.dropdown-item:not(.sd-dropdown-cancel), button.dropdown-item:not(.sd-dropdown-cancel)'
            );
            for(let i = 0; i < candidates.length; i++)
            {
                let el = candidates[i] as HTMLElement;
                if(el.hidden || el.style.display === 'none') continue;
                focus_el = el;
                break;
            }
        }
        if(!focus_el)
            focus_el = menu.querySelector('a.dropdown-item, button.dropdown-item') as HTMLElement | null;
        if(focus_el)
        {
            try { focus_el.focus({preventScroll: true}); } catch (e: any) { try { focus_el.focus(); } catch (e2: any) {} }
            try { focus_el.scrollIntoView({block: 'nearest'}); } catch (e3: any) {}
        }
    });

    $(document).on('hide.bs.dropdown', '.dropdown', function(this: HTMLElement) {
        let toggle = sd_dropdown_toggle_in(this);
        if(!toggle) return;
        let menu = sd_dropdown_menu_for_toggle(toggle);
        if(menu) sd_dropdown_clear_selected(menu);
        // Another sd-dropdown may be opening in the same tick — leave shim if so.
        setTimeout(function() {
            if(!document.querySelector('.sd-dropdown[aria-expanded="true"], .dropdown-menu.sd-dropdown-menu-centered.show'))
                set_sd_dropdown_open(false);
        }, 0);
    });

    // Escape / outside Bootstrap clear already hide; keep shim in sync if class stuck.
    $(document).on('hidden.bs.dropdown', '.dropdown', function(this: HTMLElement) {
        let toggle = sd_dropdown_toggle_in(this);
        if(!toggle) return;
        let menu = sd_dropdown_menu_for_toggle(toggle);
        if(menu) sd_dropdown_restore_menu(menu);
        if(!document.querySelector('.sd-dropdown[aria-expanded="true"], .dropdown-menu.sd-dropdown-menu-centered.show'))
            set_sd_dropdown_open(false);
        // Return focus to the control so hover-parity styles stay on the same affordance.
        // Skip on touch — focus after dismiss can eat the next settings tap on iOS.
        let coarse = false;
        try { coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches; } catch (e0: any) {}
        if(!coarse && is_ios_like_device()) coarse = true;
        if(typeof is_settings_menu_open === 'function' && is_settings_menu_open() && !coarse)
        {
            try { toggle.focus({preventScroll: true}); } catch (e: any) { try { toggle.focus(); } catch (e2: any) {} }
        }
    });
}


function is_any_text_input_active()
{
    if(typeof editor !== 'undefined' && editor.hasFocus)
        return true;

    var active = false;
    var element = document.activeElement;
    if(element != null)
    {                 
        if(element.tagName != null)
        {
            var type_name = element.tagName.toLowerCase();
            active = type_name == 'input' || type_name == 'textarea';
        }     
    }
    return active;
}
function serialize_key_code(e: any){
    let mods = ""; let code = e.code;
    if(e.altKey && !code.startsWith('Alt'))
        mods+="Alt+";
    if(e.metaKey && !code.startsWith('Meta'))
        mods+="Meta+";
    if(e.shiftKey && !code.startsWith('Shift'))
        mods+="Shift+";
    if(e.ctrlKey && !code.startsWith('Control'))
        mods+="Ctrl+";
    return mods+code;
}
var shift_pressed_state=false;
function keydown(e: any) {
    if(typeof is_settings_menu_open === 'function' && is_settings_menu_open())
    {
        if(typeof handle_settings_keydown === 'function' && handle_settings_keydown(e))
            return;
    }
    if(is_any_text_input_active())
        return;

    e.preventDefault();
    if(e.repeat)
    {
      //if a key is being pressed for a long enough time, it starts to auto-repeat: 
      //the keydown triggers again and again, and then when it's released we finally get keyup
      //we just have to ignore the autorepeats here
      return;
    }

    {
        let kb_joy = keyboard_joystick_binding();
        if(kb_joy != null)
        {
            var joystick_cmd = keyboard_joystick_maps(kb_joy.mode).down[e.code];
            if(joystick_cmd !== undefined)
            {
                emit_joystick_cmd(kb_joy.port_id+joystick_cmd);
                return;
            }
        }
    }

    let serialized_code=serialize_key_code(e);
    for(action_button of custom_keys)
    {
        if(action_button.key == e.key /* e.key only for legacy custom keys*/   
           || action_button.key == serialized_code)
        {
            let running_script=get_running_script(action_button.id);                    
            if(running_script.running == false)
            {
                running_script.action_button_released = false;
            }
            
            let on_screen_button = document.getElementById("ck"+action_button.id);
            on_screen_button?.setAttribute('key-state', 'pressed');

            execute_script(action_button.id, action_button.lang, action_button.script);
            return;
        }
    }

    if(use_symbolic_map && e.code.toLowerCase().startsWith("shift"))
    {
        shift_pressed_state=true;
        return;
    }
    var c64code = translateKey2(e.code, e.key, !use_symbolic_map);
    if(c64code !== undefined)
    {
        if(c64code.modifier != null)
        {
            wasm_schedule_key(c64code.modifier[0], c64code.modifier[1], 1, 0);
        }

        if(use_symbolic_map)
        {
            let active_sym_key_on_keycap=key_pressed_buffer[e.code];
            if( active_sym_key_on_keycap!= undefined && active_sym_key_on_keycap!=null)
            {//don't accept another symkey
                return;
            }
            key_pressed_buffer[e.code]=c64code;
        }
        wasm_schedule_key(c64code.raw_key[0], c64code.raw_key[1], 1, 0);
    }
}

let key_pressed_buffer=[];

function keyup(e: any) {
    if(typeof is_settings_menu_open === 'function' && is_settings_menu_open())
    {
        // Settings owns keys while open; don't emit emulator key releases.
        if(typeof is_settings_text_field_active === 'function' && is_settings_text_field_active())
            return;
        e.preventDefault();
        return;
    }
    if(is_any_text_input_active())
        return;

    e.preventDefault();

    {
        let kb_joy = keyboard_joystick_binding();
        if(kb_joy != null)
        {
            let maps = keyboard_joystick_maps(kb_joy.mode);
            var joystick_cmd = maps.up[e.code];
            if(joystick_cmd !== undefined)
            {
                let port_id=kb_joy.port_id;
                if( joystick_cmd=='RELEASE_FIRE'
                    ||
                    //only release axis on key_up if the last key_down for that axis was the same direction
                    port_state[port_id+'x'] == maps.down[e.code]
                    ||
                    port_state[port_id+'y'] == maps.down[e.code]
                )
                {
                    emit_joystick_cmd(port_id+joystick_cmd);
                }
                return;
            }
        }
    }

    let serialized_code=serialize_key_code(e);
    for(action_button of custom_keys)
    {
        if(action_button.key == e.key /* e.key only for legacy custom keys*/   
           || action_button.key == serialized_code)
        {
            get_running_script(action_button.id).action_button_released = true;
            let on_screen_button = document.getElementById("ck"+action_button.id);
            on_screen_button?.setAttribute('key-state', '');
        }
    }

    if(use_symbolic_map && e.code.toLowerCase().startsWith("shift"))
    {
        if(shift_pressed_state)
        {//when shift is released before the keyup of the shiftkey is done
         //release the shift in c64 too, because the following keyup will not include the shiftkey
            shift_pressed_state=false;
            var c64code = translateKey2(e.code, e.key, use_positional_mapping=true);
            wasm_schedule_key(c64code.raw_key[0], c64code.raw_key[1], 0, 0);
        }
        return;
    }

    if(use_symbolic_map)
    {
        let active_sym_key_on_keycap=key_pressed_buffer[e.code];
        if( active_sym_key_on_keycap!= undefined && active_sym_key_on_keycap!=null)
        {
            wasm_schedule_key(active_sym_key_on_keycap.raw_key[0], active_sym_key_on_keycap.raw_key[1], 0, 0);
            if(active_sym_key_on_keycap.modifier != null )
            {
                wasm_schedule_key(active_sym_key_on_keycap.modifier[0], active_sym_key_on_keycap.modifier[1], 0, 0);
            }    
        }
        key_pressed_buffer[e.code]=null;
        return;
    }

    var c64code = translateKey2(e.code, e.key, !use_symbolic_map);
    if(c64code !== undefined )
    {
        wasm_schedule_key(c64code.raw_key[0], c64code.raw_key[1], 0, 0);
        if(c64code.modifier != null )
        {
            wasm_schedule_key(c64code.modifier[0], c64code.modifier[1], 0, 0);
        }
    }
}

timestampjoy1 = null;
timestampjoy2 = null;
last_touch_cmd = null;
last_touch_fire= null;
/* callback for wasm mainsdl.cpp */
function draw_one_frame()
{
    // Start → pause/settings and pad→port restore while the emu loop runs.
    // (While settings are open the loop is halted; sd_poll handles Start there.)
    try { poll_gamepad_menu_and_restore(); } catch (e: any) {}

    // Settings panel owns gamepads / touch sticks while open.
    if(typeof is_settings_menu_open === 'function' && is_settings_menu_open())
        return;

    var gamepads=null;
    if(is_gamepad_port(port1))
    {
        gamepads = navigator.getGamepads();
        var joy1= gamepads[Number(port1)];
        // Poll every frame so axis warm-up / rest calibration runs while idle
        // (Gamepad.timestamp often stops updating when the stick is parked).
        if(joy1 != null && joy1.connected)
            handleGamePad('1', joy1);
    }
    if(is_gamepad_port(port2))
    {
        if(gamepads==null)
        {
            gamepads = navigator.getGamepads();
        }
        var joy2= gamepads[Number(port2)];
        if(joy2 != null && joy2.connected)
            handleGamePad('2', joy2);
    }
    if(port1 == 'touch')
    {
        handle_touch("1");
    }
    else if(port2 == 'touch')
    {
        handle_touch("2");
    }	
}


function handle_touch(portnr: any)
{    
    if(v_joystick == null || v_fire == null)
        return;
    try {
        var new_touch_cmd_x = "";
        if(v_joystick.right())
        {
            new_touch_cmd_x = "PULL_RIGHT";
        }
        else if(v_joystick.left())
        {
            new_touch_cmd_x = "PULL_LEFT";
        }
        else
        {
            new_touch_cmd_x = "RELEASE_X";
        }

        var new_touch_cmd_y = "";
        if(v_joystick.up())
        {
            new_touch_cmd_y = "PULL_UP";
        }
        else if(v_joystick.down())
        {
            new_touch_cmd_y = "PULL_DOWN";
        }
        else
        {
            new_touch_cmd_y ="RELEASE_Y";
        }
        var new_fire = (v_fire._pressed?"PRESS_FIRE":"RELEASE_FIRE");
        var new_touch_cmd = portnr + new_touch_cmd_x + new_touch_cmd_y;
        if( last_touch_cmd != new_touch_cmd)
        {
            last_touch_cmd = new_touch_cmd;
            emit_joystick_cmd(portnr+new_touch_cmd_x);
            emit_joystick_cmd(portnr+new_touch_cmd_y);
            //play_sound(audio_df_step);
            v_joystick.redraw_base(new_touch_cmd);
        }
        var new_touch_fire = portnr + new_fire;
        if( last_touch_fire != new_touch_fire)
        {
            last_touch_fire = new_touch_fire;
            emit_joystick_cmd(new_touch_fire);
        }
    } catch (error: any) {
        console.error("error while handle_touch: "+ error);        
    }
}

/** Last digital stick signature per port — avoid flooding WASM every frame. */
var last_gamepad_cmd: Record<string, string> = {};

/** Clear host + WASM stick residue (e.g. RT-locked PULL_UP before left-stick-only fix). */
function release_gamepad_stick_ports()
{
    var ports = ['1', '2'];
    for(var i = 0; i < ports.length; i++)
    {
        var p = ports[i];
        delete last_gamepad_cmd[p];
        try
        {
            emit_joystick_cmd(p + 'RELEASE_X');
            emit_joystick_cmd(p + 'RELEASE_Y');
            emit_joystick_cmd(p + 'RELEASE_FIRE');
        }
        catch (_e) { /* wasm not ready */ }
    }
    try
    {
        var pads = navigator.getGamepads();
        if(pads)
        {
            for(var gi = 0; gi < pads.length; gi++)
            {
                var gp = pads[gi];
                if(gp) reset_gamepad_non_stick_axis_cal(gp);
            }
        }
    }
    catch (_e2) { /* ignore */ }
}

function handleGamePad(portnr: any, gamepad: any)
{
    // Digital C64 stick via Videopac-style Gamepad API mapping (see gamepad.ts).
    var stick = read_gamepad_stick(gamepad);

    var cmd_x = stick.left ? "PULL_LEFT" : (stick.right ? "PULL_RIGHT" : "RELEASE_X");
    var cmd_y = stick.up ? "PULL_UP" : (stick.down ? "PULL_DOWN" : "RELEASE_Y");
    var cmd_f = stick.fire ? "PRESS_FIRE" : "RELEASE_FIRE";
    var sig = cmd_x + '|' + cmd_y + '|' + cmd_f;
    if(last_gamepad_cmd[portnr] === sig) return;
    last_gamepad_cmd[portnr] = sig;

    emit_joystick_cmd(portnr + cmd_x);
    emit_joystick_cmd(portnr + cmd_y);
    // Host/core exposes one fire line only; extra face buttons share PRESS_FIRE.
    emit_joystick_cmd(portnr + cmd_f);
}

var port_state={};
function emit_joystick_cmd(command: any)
{
    var port = command.substring(0,1);
    var cmd  = command.substring(1); 
  
    if(cmd == "PULL_RIGHT")
    {
        port_state[port+'x'] = cmd;
    }
    else if(cmd == "PULL_LEFT")
    {
        port_state[port+'x'] = cmd;
    }
    else if(cmd == "RELEASE_X")
    {
        port_state[port+'x'] = cmd;
    }
    else if(cmd == "PULL_UP")
    {
        port_state[port+'y'] = cmd;
    }
    else if(cmd == "PULL_DOWN")
    {
        port_state[port+'y'] = cmd;
    }
    else if(cmd == "RELEASE_Y")
    {
        port_state[port+'y'] = cmd;
    }
    else if(cmd == "RELEASE_XY")
    {
        port_state[port+'x'] = "RELEASE_X";
        port_state[port+'y'] = "RELEASE_Y";
    }
    else if(cmd=="PRESS_FIRE")
    {
        port_state[port+'fire']= cmd;
    }
    else if(cmd=="RELEASE_FIRE")
    {
        port_state[port+'fire']= cmd;
    }

    send_joystick(PORT_ACCESSOR.MANUAL, port, command);
/*
    console.log("portstate["+port+"x]="+port_state[port+'x']);
    console.log("portstate["+port+"y]="+port_state[port+'y']);
*/

}

const PORT_ACCESSOR = {
    MANUAL: 'MANUAL',
    BOT: 'BOT'
}

var current_port_owner = {
    1:PORT_ACCESSOR.MANUAL,
    2:PORT_ACCESSOR.MANUAL,
}; 

function set_port_owner(port: any, new_owner: any)
{
    var previous_owner=current_port_owner[port];
    current_port_owner[port]=new_owner;
    if(new_owner==PORT_ACCESSOR.MANUAL)
    {
       restore_manual_state(port);
    }
    return previous_owner;
}
function send_joystick( accessor: any, port: any, command: any )
{
    if(accessor == current_port_owner[port])
    {
        wasm_joystick(command);
    }
}

function restore_manual_state(port: any)
{
    if(port_state[port+'x'] !== undefined && !port_state[port+'x'].includes("RELEASE")) 
    {
        wasm_joystick( port + port_state[port+'x'] );
    }
    if(port_state[port+'y'] !== undefined && !port_state[port+'y'].includes("RELEASE")) 
    {
        wasm_joystick( port + port_state[port+'y'] );
    }
    if(port_state[port+'fire'] !== undefined && !port_state[port+'fire'].includes("RELEASE")) 
    {
        wasm_joystick( port + port_state[port+'fire'] );
    }
}



function InitWrappers() {
    // Bind centred pickers before any later init that might throw on iOS —
    // otherwise Bootstrap falls back to under-button absolute menus with no shim.
    try { bind_sd_dropdown_menus(); } catch (_bindEarly: any) {}

    wasm_loadfile = Module.cwrap('wasm_loadFile', 'string', ['string', 'array', 'number','number']);
    wasm_key = Module.cwrap('wasm_key', 'undefined', ['number', 'number', 'number']);
    wasm_toggleFullscreen = Module.cwrap('wasm_toggleFullscreen', 'undefined');
    wasm_joystick = Module.cwrap('wasm_joystick', 'undefined', ['string']);
    wasm_reset = Module.cwrap('wasm_reset', 'undefined');
    wasm_halt = Module.cwrap('wasm_halt', 'undefined');
    wasm_run = Module.cwrap('wasm_run', 'undefined');
    wasm_take_user_snapshot = Module.cwrap('wasm_take_user_snapshot', 'string');

    wasm_create_renderer = Module.cwrap('wasm_create_renderer', 'undefined', ['string']);
    wasm_set_warp = Module.cwrap('wasm_set_warp', 'undefined', ['number']);
    wasm_set_borderless = Module.cwrap('wasm_set_borderless', 'undefined', ['number']);
    wasm_press_play = Module.cwrap('wasm_press_play', 'undefined');
    wasm_press_stop = Module.cwrap('wasm_press_stop', 'undefined');
    wasm_rewind = Module.cwrap('wasm_rewind', 'undefined');
    wasm_sprite_info = Module.cwrap('wasm_sprite_info', 'string');
    wasm_set_sid_model = Module.cwrap('wasm_set_sid_model', 'undefined', ['number']);

    wasm_cut_layers = Module.cwrap('wasm_cut_layers', 'undefined', ['number']);

    wasm_rom_info = Module.cwrap('wasm_rom_info', 'string');

    wasm_set_2nd_sid = Module.cwrap('wasm_set_2nd_sid', 'undefined', ['number']);

    wasm_set_sid_engine = Module.cwrap('wasm_set_sid_engine', 'undefined', ['string']);

    wasm_get_cpu_cycles = Module.cwrap('wasm_get_cpu_cycles', 'number');
    wasm_set_color_palette = Module.cwrap('wasm_set_color_palette', 'undefined', ['string']);

    wasm_schedule_key = Module.cwrap('wasm_schedule_key', 'undefined', ['number', 'number', 'number', 'number']);

    wasm_peek = Module.cwrap('wasm_peek', 'number', ['number']);
    wasm_poke = Module.cwrap('wasm_poke', 'undefined', ['number', 'number']);
    wasm_retro_shell_get_text = Module.cwrap('wasm_retro_shell_get_text', 'string');
    wasm_retro_shell_get_cursor = Module.cwrap('wasm_retro_shell_get_cursor', 'number');
    wasm_retro_shell_press_key = Module.cwrap('wasm_retro_shell_press_key', 'undefined', ['number']);
    wasm_retro_shell_press_special = Module.cwrap('wasm_retro_shell_press_special', 'undefined', ['number','number']);
    wasm_export_disk = Module.cwrap('wasm_export_disk', 'string',['number']);
    wasm_configure = Module.cwrap('wasm_configure', 'undefined', ['string', 'number']);
    wasm_get_config = Module.cwrap('wasm_get_config', 'number', ['string', 'number']);
    wasm_write_string_to_ser = Module.cwrap('wasm_write_string_to_ser', 'undefined', ['string']);
    wasm_print_error = Module.cwrap('wasm_print_error', 'undefined', ['number']);

    wasm_get_sound_buffer_address = Module.cwrap('wasm_get_sound_buffer_address', 'number');
    wasm_copy_into_sound_buffer = Module.cwrap('wasm_copy_into_sound_buffer', 'number');
    wasm_set_sample_rate = Module.cwrap('wasm_set_sample_rate', 'undefined', ['number']);
    wasm_auto_type = Module.cwrap('wasm_auto_type', 'undefined', ['string']);
    wasm_has_disk = Module.cwrap('wasm_has_disk', 'number', ['string']);
    wasm_eject_disk = Module.cwrap('wasm_eject_disk', 'undefined', ['string']);
    try {
        wasm_has_tape = (typeof Module['_wasm_has_tape'] === 'function')
            ? Module.cwrap('wasm_has_tape', 'number')
            : null;
    } catch (e: any) { wasm_has_tape = null; }
    try {
        wasm_eject_tape = (typeof Module['_wasm_eject_tape'] === 'function')
            ? Module.cwrap('wasm_eject_tape', 'undefined')
            : null;
    } catch (e: any) { wasm_eject_tape = null; }
    try {
        wasm_expansion_port_info = Module.cwrap('wasm_expansion_port_info', 'number');
    } catch (e: any) { wasm_expansion_port_info = null; }
    try {
        wasm_detach_cartridge = Module.cwrap('wasm_detach_cartridge', 'undefined');
    } catch (e: any) { wasm_detach_cartridge = null; }
    try {
        wasm_press_cartridge_button = (typeof Module['_wasm_press_cartridge_button'] === 'function')
            ? Module.cwrap('wasm_press_cartridge_button', 'undefined', ['number'])
            : null;
    } catch (e: any) { wasm_press_cartridge_button = null; }
    try {
        wasm_release_cartridge_button = (typeof Module['_wasm_release_cartridge_button'] === 'function')
            ? Module.cwrap('wasm_release_cartridge_button', 'undefined', ['number'])
            : null;
    } catch (e: any) { wasm_release_cartridge_button = null; }

    const drive_loudness_slider = document.getElementById('drive_loudness_slider');
    set_drive_loudness = (new_volume: any)=>{
        const volume = parseFloat(new_volume);
        current_sound_volume = volume*2.5;
        drive_loudness = current_sound_volume;
        console.log(`drive sounds set to: ${volume * 100}%`);
        $("#drive_loudness_text").text('Drive sounds');
        save_setting('drive_loudness', new_volume);
    }
    drive_loudness_slider.addEventListener('input', (event: any) => {
        set_drive_loudness(event.target.value);
    });
 
    let loaded_drive_loudness=load_setting('drive_loudness', 0.25);
    set_drive_loudness(loaded_drive_loudness);
    $("#drive_loudness_slider").val(loaded_drive_loudness);


    const volumeSlider = document.getElementById('volume-slider');
    set_volume = (new_volume: any)=>{
        const volume = parseFloat(new_volume);
        current_sound_volume = volume*5;
        if(typeof gainNode !== "undefined") 
            gainNode.gain.value = current_sound_volume;
        console.log(`Audio output set to: ${volume * 100}%`);
        $("#volumetext").text('Audio output');
        save_setting('master_sound_volume', new_volume);
    }
    volumeSlider.addEventListener('input', (event: any) => {
        set_volume(event.target.value);
    });
 
    let loaded_vol=load_setting('master_sound_volume', 0.5);
    set_volume(loaded_vol);
    $("#volume-slider").val(loaded_vol);

    resume_audio=async ()=>{
        try {
            await audioContext.resume();  
        }
        catch (e: any) {
            console.error(e); console.error("try to setup audio from scratch...");
            try {
                await audioContext.close();
            }
            finally
            {
                audio_connected=false; 
                audioContext=new AudioContext();
            }
        }
    }

    connect_audio_processor = async () => {
        if(audioContext.state !== 'running') {
            await resume_audio();  
        }
        if(audio_connected==true)
            return; 
        if(audioContext.state !== 'running') {
            return;  
        }
        audio_connected=true;
        wasm_set_sample_rate(audioContext.sampleRate);
        console.log("try connecting audioprocessor");           
        await audioContext.audioWorklet.addModule('js/audioprocessor.js');
        worklet_node = new AudioWorkletNode(audioContext, 'audioprocessor', {
            outputChannelCount: [1],
            numberOfInputs: 0,
            numberOfOutputs: 1
        });
        
        let sound_buffer_address = wasm_get_sound_buffer_address();
        soundbuffer_slots_mono=[];
        for(slot=0;slot<12;slot++)
        {
            soundbuffer_slots_mono.push(
                new Float32Array(Module.HEAPF32.buffer, sound_buffer_address+(slot*1024)*4, 1024));
        }

        empty_shuttles=new RingBuffer(12);
        worklet_node.port.onmessage = (msg: any) => {
            //direct c function calls with preceeding Module._ are faster than cwrap
            let samples=Module._wasm_copy_into_sound_buffer();
            let shuttle = msg.data;
            if(samples<1024)
            {
                if(shuttle!="empty")
                {
                    empty_shuttles.write(shuttle);
                }
                return;
            }
            let slot=0;
            while(samples>=1024)
            {
                if(shuttle == null || shuttle=="empty")
                {
                    if(!empty_shuttles.isEmpty())
                    {
                        shuttle = empty_shuttles.read();
                    }
                    else
                    {
                      return;
                    }
                }
                shuttle.set(soundbuffer_slots_mono[slot++]);
                worklet_node.port.postMessage(shuttle, [shuttle.buffer]);
                shuttle=null;
                samples-=1024;
            }            
        };
        worklet_node.port.onmessageerror = (msg: any) => {
            console.log("audio processor error:"+msg);
        };

        gainNode = audioContext.createGain();
        gainNode.gain.value = current_sound_volume;
        worklet_node.connect(gainNode);
        gainNode.connect(audioContext.destination);
//        worklet_node.connect(audioContext.destination);        
    }

    connect_audio_processor_stereo = async () => {
        if(audioContext.state !== 'running') {
            await resume_audio();  
        }
        if(audio_connected==true)
            return; 
        if(audioContext.state !== 'running') {
            return;  
        }
        audio_connected=true;
        wasm_set_sample_rate(audioContext.sampleRate);
        console.log("try connecting audioprocessor");           
        await audioContext.audioWorklet.addModule('js/audioprocessor_stereo.js');
        worklet_node_stereo = new AudioWorkletNode(audioContext, 'audioprocessor_stereo', {
            outputChannelCount: [2],
            numberOfInputs: 0,
            numberOfOutputs: 1
        });

        let sound_buffer_address = wasm_get_sound_buffer_address();
        soundbuffer_slots_stereo=[];
        for(slot=0;slot<12;slot++)
        {
            soundbuffer_slots_stereo.push(
                new Float32Array(Module.HEAPF32.buffer, sound_buffer_address+(slot*2048)*4, 2048));
        }

        empty_shuttles_stereo=new RingBuffer(16);
        worklet_node_stereo.port.onmessage = (msg: any) => {
            //direct c function calls with preceeding Module._ are faster than cwrap
            let samples=Module._wasm_copy_into_sound_buffer_stereo();
            let shuttle = msg.data;
            if(samples<1024)
            {
                if(shuttle!="empty")
                {
                    empty_shuttles_stereo.write(shuttle);
                }
                return;
            }
            let slot=0;
            while(samples>=1024) 
            {
                if(shuttle == null || shuttle=="empty")
                {
                    if(!empty_shuttles_stereo.isEmpty())
                    {
                        shuttle = empty_shuttles_stereo.read();
                    }
                    else
                    {
                      return;
                    }
                }
                shuttle.set(soundbuffer_slots_stereo[slot++]);
                worklet_node_stereo.port.postMessage(shuttle, [shuttle.buffer]);
                shuttle=null;
                samples-=1024;
            }            
        };
        worklet_node_stereo.port.onmessageerror = (msg: any) => {
            console.log("audio processor error:"+msg);
        };
        gainNode = audioContext.createGain();
        gainNode.gain.value = current_sound_volume;
        worklet_node_stereo.connect(gainNode);
        gainNode.connect(audioContext.destination);
//        worklet_node_stereo.connect(audioContext.destination);        
    }


//---
    config_audio_thread = async function (audio_device: any)
    {
        //close current device
        Module._wasm_close_main_thread_audio();     

        if(typeof worklet_node !== 'undefined')
        {
            audio_connected=false;
            worklet_node.port.postMessage(null);
            worklet_node.disconnect();
            document.removeEventListener('click', connect_audio_processor, false);                
        }

        if(typeof worklet_node_stereo !== 'undefined')
        {
            worklet_node_stereo.port.postMessage(null);
            worklet_node_stereo.disconnect();
            document.removeEventListener('click', connect_audio_processor_stereo, false);
        }
        audio_connected=false;

        current_audio_device=audio_device;

        //open and unlock new audio device

        if(current_audio_device == 'main thread (mono)')
        {
            Module._wasm_open_main_thread_audio();
        }
        unlock_WebAudio();
        add_unlock_user_action();
    }

    add_unlock_user_action = function(){
         //in case we did go suspended reinstall the unlock events
        document.removeEventListener('click',unlock_WebAudio);
        document.addEventListener('click',unlock_WebAudio, false);

        //iOS safari does not bubble click events on canvas so we add this extra event handler here
        let canvas=document.getElementById('canvas');
        canvas.removeEventListener('touchstart',unlock_WebAudio);
        canvas.addEventListener('touchstart',unlock_WebAudio,false);    
    }
    remove_unlock_user_action = function(){
        //if it runs we dont need the unlock handlers, has no effect when handler already removed 
        document.removeEventListener('click',unlock_WebAudio);
        document.getElementById('canvas').removeEventListener('touchstart',unlock_WebAudio);
    }

    //when app becomes hidden/visible
    window.addEventListener("visibilitychange", async () => {
        if(document.visibilityState == "hidden") {
            console.log("visibility=hidden");
            let is_full_screen=document.fullscreenElement!=null;
            console.log("fullscreen="+is_full_screen);
            if(!is_full_screen)
            {//safari bug: goes visible=hidden when entering fullscreen
             //in that case don't disable the audio 
                try { audioContext.suspend(); } catch (e: any){ console.error(e);}
            }
        }
        else
        {
            try { await unlock_WebAudio(); } catch (e: any){ console.error(e);}
            add_unlock_user_action();
        }
        if(document.visibilityState === "visible" && wakeLock !== null)
        {
            if(is_running())
            {
//                alert("req wakelock again "+document.visibilityState);
                set_wake_lock(true);
            }
        }
    });

    //when app is going to background
    window.addEventListener('blur', ()=>{
        Module._wasm_keyboard_reset();
        //reset touch on virtual joystick
 //       if(v_joystick !==null) v_joystick._touchIdx=null;
 //       if(v_fire !==null) v_fire._touchIdx=null;
    });

    //when app is coming to foreground again
    window.addEventListener('focus', async ()=>{ 
        Module._wasm_keyboard_reset();
        //reset touch on virtual joystick
//        if(v_joystick !==null) v_joystick._touchIdx=null;
//        if(v_fire !==null) v_fire._touchIdx=null;
    });
    

    audioContext.onstatechange = () => {
        let state = audioContext.state;
        console.error(`audioContext.state=${state}`);
        if(state!=='running'){
            add_unlock_user_action();
        }
        else {
            remove_unlock_user_action();
        }
    }
    unlock_WebAudio=async function() {
        try { 
            if(current_audio_device == 'main thread (mono)')
            {
                if(audioContext.state !== 'running') {
                    //for floppy drive sounds
                    await audioContext.resume();  
                }
            }
            else if(current_audio_device == 'mono audio')
            {
                await connect_audio_processor();
            }
            else if(current_audio_device == 'stereo audio')
            {
                await connect_audio_processor_stereo();
            }
            if(audioContext.state==="running")
            {
                remove_unlock_user_action();
            }
        } 
        catch (e: any){ console.error(e);}

        try { 
            set_wake_lock(use_wake_lock);
        } catch (e: any){ console.error(e);}
    }

    function normalize_audio_device(value: any): string {
        var key = String(value == null ? '' : value).trim();
        var lower = key.toLowerCase();
        if(lower === 'stereo audio') return 'stereo audio';
        if(lower === 'mono audio') return 'mono audio';
        if(lower === 'main thread (mono)') return 'main thread (mono)';
        return key;
    }
    function audio_device_label(value: any): string {
        var key = normalize_audio_device(value);
        var menu = document.getElementById('choose_audio_device');
        if(menu)
        {
            var items = menu.querySelectorAll('a.dropdown-item');
            for(var i = 0; i < items.length; i++)
            {
                if((items[i] as HTMLElement).getAttribute('data-value') === key)
                    return (items[i].textContent || key).trim() || key;
            }
        }
        if(key === 'stereo audio') return 'Stereo audio';
        if(key === 'main thread (mono)') return 'Main thread (mono)';
        if(key === 'mono audio') return 'Mono audio';
        return key;
    }
    set_audio_device = function (audio_device: any) {
        audio_device = normalize_audio_device(audio_device);
        if(audio_device !== 'mono audio' && audio_device !== 'stereo audio')
        {
            audio_device='mono audio';
        }
        var btn = document.getElementById('button_audio_device');
        if(btn)
        {
            btn.setAttribute('data-value', audio_device);
            btn.textContent = audio_device_label(audio_device);
        }
        config_audio_thread(audio_device);
    }
    $('#choose_audio_device a').click(function () 
    {
        let audio_device=$(this).attr('data-value') || $(this).text();
        audio_device = normalize_audio_device(audio_device);
        set_audio_device(audio_device);
        save_setting('audio_device',audio_device)
        steamos_settings_focus();
    });    
    set_audio_device(load_setting('audio_device', 'mono audio'));


//----

    get_audio_context=function() {
        if(current_audio_device.includes('main thread'))
        {
            if (typeof Module === 'undefined'
            || typeof Module.SDL2 == 'undefined'
            || typeof Module.SDL2.audioContext == 'undefined')
            {
                return null;
            }
            else
            {
                return Module.SDL2.audioContext;
            }
        }
        else
            return audioContext;
    }
    window.addEventListener('message', (event: any) => {
        if(event.data == "poll_state")
        {
            window.parent.postMessage({ msg: 'render_run_state', value: is_running(), is_warping:  Module._wasm_is_warping() },"*");
            var audio_context=get_audio_context(); 
            window.parent.postMessage({ msg: 'render_current_audio_state', 
                value: audio_context == null ? 'suspended' : audio_context.state},"*"); 
        }
        else if(event.data == "button_run()")
        {
            if(required_roms_loaded)
            {
                app.button_run_click();
                window.parent.postMessage({ msg: 'render_run_state', value: is_running(), is_warping:  Module._wasm_is_warping() },"*");
            }
        }
        else if(event.data == "toggle_audio()")
        {
            var context = get_audio_context();
            if (context !=null)
            {
                if(context.state == 'suspended') {
                    context.resume();
                }
                else if (context.state == 'running')
                {
                    context.suspend();
                }
            }
            window.parent.postMessage({ msg: 'render_current_audio_state', 
                value: context == null ? 'suspended' : context.state },"*");
        }
        else if(event.data == "open_zip()")
        {
            var modal = $('#modal_file_slot'); 
            if(modal.is(':visible'))
            {
                modal.modal('hide');
            }
            else
            {
                if(required_roms_loaded && last_zip_archive_name != null)
                {
                    file_slot_file_name = last_zip_archive_name;
                    file_slot_file = last_zip_archive;
                    configure_file_dialog();
                }
            }
        }
        else if(event.data.cmd == "script")
        {
            let AsyncFunction = Object.getPrototypeOf(async function(){}).constructor
            let js_script_function=new AsyncFunction(event.data.script);
            js_script_function();
        }
        else if(event.data.cmd == "load")
        {
            function copy_to_local_storage(romtype: any, byteArray: any)
            {
                if(romtype != "")
                {
                    local_storage_set(romtype+".bin", ToBase64(byteArray));
                    load_roms(false);
                }
            }

            let with_reset=false;
            //check if any roms should be preloaded first... 
            if(event.data.floppy_rom !== undefined)
            {
                let byteArray = event.data.floppy_rom;
                let rom_type=wasm_loadfile("1541.rom", byteArray, byteArray.byteLength);
                copy_to_local_storage(rom_type, byteArray);
                with_reset=true;
            }
            if(event.data.basic_rom !== undefined)
            {
                let byteArray = event.data.basic_rom;
                let rom_type=wasm_loadfile("basic.rom", byteArray, byteArray.byteLength);
                copy_to_local_storage(rom_type, byteArray);
                with_reset=true;
            }
            if(event.data.kernal_rom !== undefined)
            {
                let byteArray = event.data.kernal_rom;
                let rom_type=wasm_loadfile("kernal.rom", byteArray, byteArray.byteLength);
                copy_to_local_storage(rom_type, byteArray);
                with_reset=true;
            }
            if(event.data.charset_rom !== undefined)
            {
                let byteArray = event.data.charset_rom;
                let rom_type=wasm_loadfile("charset.rom", byteArray, byteArray.byteLength);
                copy_to_local_storage(rom_type, byteArray);
                with_reset=true;
            }
            if(with_reset){
                wasm_reset();
                reset_keyboard();
            }
            if(event.data.file_name !== undefined && event.data.file !== undefined)
            {
                file_slot_file_name = event.data.file_name;
                file_slot_file = event.data.file;
                //if there is still a zip file in the fileslot, eject it now
                $("#button_eject_zip").click();
                configure_file_dialog(reset=false);
            }
        }
    }); 
    
    loadTheme();
    
    //--- mouse pointer lock
    canvas = document.querySelector('canvas');
    canvas.requestPointerLock = canvas.requestPointerLock ||
                                canvas.mozRequestPointerLock;

    document.exitPointerLock = document.exitPointerLock ||
                            document.mozExitPointerLock;

    has_pointer_lock=false;
    try_to_lock_pointer=0;
    has_pointer_lock_fallback=false;
    window.last_mouse_x=0;
    window.last_mouse_y=0;

    is_pointer_lock_supported = 'pointerLockElement' in document ||
            'requestPointerLock' in Element.prototype;

    request_pointerlock = async function() {
        if(!is_pointer_lock_supported)
        {
            if(!has_pointer_lock_fallback)
            {
                add_pointer_lock_fallback();      
            }
            return;
        }
        if(!has_pointer_lock && try_to_lock_pointer <20)
        {
            try_to_lock_pointer++;
            try {
                if(has_pointer_lock_fallback) {remove_pointer_lock_fallback();}
                await canvas.requestPointerLock();
                try_to_lock_pointer=0;
            } catch (error: any) {
                await sleep(100);
                await request_pointerlock();                
            }
        }
    };
    
    window.add_pointer_lock_fallback=()=>{
        document.addEventListener("mousemove", updatePosition_fallback, false); 
        document.addEventListener("mousedown", mouseDown, false);
        document.addEventListener("mouseup", mouseUp, false);
        has_pointer_lock_fallback=true;
    };
    window.remove_pointer_lock_fallback=()=>{
        document.removeEventListener("mousemove", updatePosition_fallback, false); 
        document.removeEventListener("mousedown", mouseDown, false);
        document.removeEventListener("mouseup", mouseUp, false);
        has_pointer_lock_fallback=false;
    };
    document.addEventListener('pointerlockerror', add_pointer_lock_fallback, false);

    // Hook pointer lock state change events for different browsers
    document.addEventListener('pointerlockchange', lockChangeAlert, false);
    document.addEventListener('mozpointerlockchange', lockChangeAlert, false);

    function lockChangeAlert() {
        if (document.pointerLockElement === canvas ||
            document.mozPointerLockElement === canvas) {
            has_pointer_lock=true;
//            console.log('The pointer lock status is now locked');
            document.addEventListener("mousemove", updatePosition, false);
            document.addEventListener("mousedown", mouseDown, false);
            document.addEventListener("mouseup", mouseUp, false);

        } else {
//            console.log('The pointer lock status is now unlocked');  
            document.removeEventListener("mousemove", updatePosition, false);
            document.removeEventListener("mousedown", mouseDown, false);
            document.removeEventListener("mouseup", mouseUp, false);

            has_pointer_lock=false;
        }
    }
    var mouse_port=1;
    function updatePosition(e: any) {
        if(e.movementX != 0 || e.movementY !=0)
            Module._wasm_mouse(mouse_port,e.movementX,e.movementY);
    }
    function updatePosition_fallback(e: any) {
        let movementX=e.screenX-window.last_mouse_x;
        let movementY=e.screenY-window.last_mouse_y;
        window.last_mouse_x=e.screenX;
        window.last_mouse_y=e.screenY;
        let border_speed=4;
        let border_pixel=2;
    
        if(e.screenX<=border_pixel)
          movementX=-border_speed;
        if(e.screenX>=window.innerWidth-border_pixel)
          movementX=border_speed;
        if(e.screenY<=border_pixel)
          movementY=-border_speed;
        if(e.screenY>=window.innerHeight-border_pixel)
          movementY=border_speed;        
        Module._wasm_mouse(mouse_port,movementX*8,movementY*8);  
    }
    function mouseDown(e: any) {
        Module._wasm_mouse_button(mouse_port,e.which, 1/* down */);
    }
    function mouseUp(e: any) {
        Module._wasm_mouse_button(mouse_port,e.which, 0/* up */);
    }

    //--
    mouse_touchpad_port=1;
    mouse_touchpad_move_touch=null;
    mouse_touchpad_left_button_touch=null;
    mouse_touchpad_right_button_touch=null;

    function emulate_mouse_touchpad_start(e: any)
    {
        for (var i=0; i < e.changedTouches.length; i++) {
            let touch = e.changedTouches[i];
        
            let mouse_touchpad_move_area= left_handed ? 
                    touch.clientX >= window.innerWidth/2:
                    touch.clientX < window.innerWidth/2;
            let mouse_touchpad_button_area=!mouse_touchpad_move_area;

            if(mouse_touchpad_button_area)
            {
                let left_button = touch.clientY >= window.innerHeight/2;
                if(left_button)
                {
                    mouse_touchpad_left_button_touch=touch; 
                    Module._wasm_mouse_button(mouse_touchpad_port,1, 1/* down */);                
                }
                else
                {
                    mouse_touchpad_right_button_touch=touch; 
                    Module._wasm_mouse_button(mouse_touchpad_port,3, 1/* down */);                
                }
            }
            else
            {
                mouse_touchpad_move_touch=touch;
            }

        }
    }
    function emulate_mouse_touchpad_move(e: any)
    {
        for (var i=0; i < e.changedTouches.length; i++) {
            let touch = e.changedTouches[i];
            if(mouse_touchpad_move_touch!=null && 
                mouse_touchpad_move_touch.identifier== touch.identifier)
            {
                Module._wasm_mouse(
                    mouse_touchpad_port,
                    (touch.clientX-mouse_touchpad_move_touch.clientX)*8,
                    (touch.clientY-mouse_touchpad_move_touch.clientY)*8
                );
                mouse_touchpad_move_touch=touch;
            }
        }
    }
    function emulate_mouse_touchpad_end(e: any)
    {
        for (var i=0; i < e.changedTouches.length; i++) {
            let touch = e.changedTouches[i];
            if(mouse_touchpad_move_touch!=null && 
                mouse_touchpad_move_touch.identifier== touch.identifier)
            {
                mouse_touchpad_move_touch=null;
            }
            else if(mouse_touchpad_left_button_touch != null && 
                mouse_touchpad_left_button_touch.identifier == touch.identifier)
            {
                Module._wasm_mouse_button(mouse_touchpad_port,1, 0/* down */);
                mouse_touchpad_left_button_touch=null;
            }
            else if(mouse_touchpad_right_button_touch != null && 
                mouse_touchpad_right_button_touch.identifier == touch.identifier)
            {
                Module._wasm_mouse_button(mouse_touchpad_port,3, 0/* down */);
                mouse_touchpad_right_button_touch=null;
            }
        }
    }
    //check if call_param_mouse is set
    call_param_mouse=false;
    if(call_param_mouse)
    {
        if(call_param_touch==true)
        {
            port1="mouse touchpad";
            sync_port_dropdown(1, port1);
            mouse_touchpad_pattern=port1;
            mouse_touchpad_port=1;
            document.addEventListener('touchstart',emulate_mouse_touchpad_start, false);
            document.addEventListener('touchmove',emulate_mouse_touchpad_move, false);
            document.addEventListener('touchend',emulate_mouse_touchpad_end, false);
            if(port2=="touch")
            {
                port2="none";
                sync_port_dropdown(2, port2);
            }    
        }
        else
        { 
            port1="mouse";
            sync_port_dropdown(1, port1);
            canvas.addEventListener('click', request_pointerlock);
        }
    }
    //--

    installKeyboard();
    add_click("button_keyboard", function(){
        $('#virtual_keyboard').collapse('toggle');
        setTimeout( scaleVMCanvas, 500);
    });



    window.addEventListener("orientationchange", function() {
      setTimeout( scaleVMCanvas, 500);
    });

    window.addEventListener("resize", function() {
      setTimeout( scaleVMCanvas, 500);
    });
    
    const menu_toggle_pause_svg = `<svg class="bi bi-pause-fill" width="1.6em" height="auto" viewBox="0 0 16 16" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path d="M5.5 3.5A1.5 1.5 0 0 1 7 5v6a1.5 1.5 0 0 1-3 0V5a1.5 1.5 0 0 1 1.5-1.5zm5 0A1.5 1.5 0 0 1 12 5v6a1.5 1.5 0 0 1-3 0V5a1.5 1.5 0 0 1 1.5-1.5z"/>
      </svg>`;

    set_menu_toggle_icon = function(menu_open: any) {
        const btn = document.getElementById("button_show_menu");
        if(!btn) return;
        // Pause chrome only; Resume lives in the settings top toolbar while the panel is open.
        btn.innerHTML = menu_toggle_pause_svg;
        btn.setAttribute("aria-expanded", menu_open ? "true" : "false");
        btn.setAttribute("aria-label", "menu");
        btn.removeAttribute("title");
        btn.removeAttribute("data-original-title");
    };

    // SteamOS settings: left section nav (global — settings search reads/writes it)
    steamos_active_section = 'running';

    $('#navbar').on('hide.bs.collapse', function () {
        if(steamos_active_section === 'state' && is_running())
        {
            try{wasm_run();} catch (e: any) {}
        }
        document.body.classList.remove('menu-panel-open');
        set_menu_toggle_icon(false);
        try { sd_stop_gamepad_nav(); } catch (e: any) {}
        sd_nav_last_el = null;
        // Neutral stick before emu resumes — clears RT/settings-nav residue.
        try { release_gamepad_stick_ports(); } catch (e: any) {}
        // Resume: settings closed via Resume / Escape / toggle — run again if paused for the panel.
        if(typeof app !== 'undefined' && typeof app.button_run_click === 'function' && !is_running())
        {
            app.button_run_click();
        }
    });

    $('#navbar').on('show.bs.collapse', function () {
        document.body.classList.add('menu-panel-open');
        set_menu_toggle_icon(true);
        // Drop any stuck PULL_* (e.g. RT→axis residue) so settings nav starts neutral.
        try { release_gamepad_stick_ports(); } catch (e: any) {}
        // Pause emulation while settings are open (CPU/main loop, not just the overlay).
        if(typeof app !== 'undefined' && typeof app.button_run_click === 'function' && is_running())
        {
            app.button_run_click();
        }
    });

    $('#navbar').on('shown.bs.collapse', function () {
        refresh_steamos_settings_panel();
        try { sync_gamepad_port_menus(); } catch (e: any) {}
        if(steamos_active_section === 'state')
        {
            try { load_browser('snapshots'); } catch (e: any) { console.error(e); }
        }
        if(steamos_active_section === 'media')
        {
            try { load_media_library(true); } catch (e: any) { console.error(e); }
        }
        if(steamos_active_section === 'system')
        {
            try { refresh_disk_drive_rows(); } catch (e: any) { console.error(e); }
        }
        if(steamos_active_section === 'running')
        {
            try { refresh_running_section(); } catch (e: any) { console.error(e); }
        }
        try { sd_start_gamepad_nav(); } catch (e: any) {}
        try { steamos_settings_focus(); } catch (e: any) {}
    });

    steamos_show_section = function(sectionId: any) {
        if(sectionId === 'search')
        {
            try { steamos_show_search_panel(); } catch (e: any) {}
            return;
        }
        // Leaving live search for a normal section.
        try { steamos_search_active = false; } catch (e: any) {}
        if(sectionId === 'firmware')
        {
            try { refresh_firmware_panel_status(); } catch (e) {}
        }
        const was_state = steamos_active_section === 'state' ||
            (steamos_active_section === 'search' && steamos_search_prev_section === 'state');
        const leaving_state = was_state && sectionId !== 'state';
        const items = document.querySelectorAll('.sd-nav-item[data-sd-section]');
        const panels = document.querySelectorAll('.sd-panel');
        let nav_section = sectionId;
        let resume_active = false;
        try {
            const viewing_library_item = typeof library_item_view_name !== 'undefined' && !!library_item_view_name;
            if(sectionId === 'running')
            {
                nav_section = viewing_library_item ? 'media' : '';
                resume_active = !viewing_library_item;
            }
        } catch (e: any) {}
        items.forEach((el: any) => {
            const on = !!nav_section && el.getAttribute('data-sd-section') === nav_section;
            el.classList.toggle('active', on);
        });
        const resume_btn = document.getElementById('button_resume');
        if(resume_btn)
            resume_btn.classList.toggle('active', resume_active);
        panels.forEach((el: any) => {
            const on = el.getAttribute('data-sd-section') === sectionId;
            el.classList.toggle('active', on);
            if(on) el.removeAttribute('hidden');
            else el.setAttribute('hidden', '');
        });
        const content = document.querySelector('.sd-content');
        if(content) content.scrollTop = 0;
        steamos_active_section = sectionId;
        if(sectionId !== 'search')
        {
            steamos_search_prev_section = sectionId;
        }
        if(leaving_state && is_running())
        {
            try{wasm_run();} catch (e: any) {}
        }
        if(sectionId === 'state')
        {
            try { load_browser('snapshots'); } catch (e: any) { console.error(e); }
        }
        if(sectionId === 'media')
        {
            try { place_device_insert_input('run_file'); } catch (e: any) { console.error(e); }
            try { load_media_library(true); } catch (e: any) { console.error(e); }
        }
        else
        {
            try { place_device_insert_input('devices'); } catch (e: any) { console.error(e); }
        }
        if(sectionId === 'system')
        {
            try { refresh_disk_drive_rows(); } catch (e: any) { console.error(e); }
            try { show_browser_storage_info(); } catch (e: any) { console.error(e); }
            try { sync_gamepad_port_menus(); } catch (e: any) {}
        }
        if(sectionId === 'running')
        {
            try { refresh_running_section(); } catch (e: any) { console.error(e); }
        }
        if(sectionId === 'drives' || sectionId === 'performance')
            refresh_steamos_settings_panel();
    };

    refresh_steamos_settings_panel = function() {
        try { show_drive_config(); } catch (e: any) {}
        try { refresh_disk_drive_rows(); } catch (e: any) {}
        try {
            let traits = JSON.parse(wasm_rom_info());
            if(traits.crt.startsWith("REU"))
            {
                let mem=traits.crt.replace("REU","")/1024;
                mem = mem<1024 ? `${mem} KB`:`${mem/1024} MB` ;
                sync_expansion_ram_button("REU "+mem);
            }
            else if(traits.crt.startsWith("GeoRam"))
            {
              let mem=traits.crt.replace("GeoRam","")/1024;
              mem = mem<1024 ? `${mem} KB`:`${mem/1024} MB` ;
              sync_expansion_ram_button("GeoRAM "+mem);
            }
            else
            {
                sync_expansion_ram_button("none");
            }
        } catch (e: any) {}
        try { show_browser_storage_info(); } catch (e: any) {}
    };

    document.querySelectorAll('.sd-nav-item[data-sd-section]').forEach((btn: any) => {
        btn.addEventListener('click', function() {
            var section = this.getAttribute('data-sd-section');
            if(section === 'media')
            {
                try {
                    if(typeof clear_library_item_view === 'function')
                        clear_library_item_view();
                } catch (e: any) {}
            }
            steamos_show_section(section);
        });
    });

    try { setup_steamos_section_search(); } catch (e: any) { console.error(e); }

    add_click("button_resume", function() {
        try {
            if(typeof clear_library_item_view === 'function')
                clear_library_item_view();
        } catch (e: any) {}
        try {
            if(typeof steamos_show_section === 'function')
                steamos_show_section('running');
        } catch (e: any) {
            console.error(e);
        }
    });

    // Devices group: three-dot More menus (Insert / Eject / Download + Cancel chrome)
    try { bind_device_more_menus(); } catch (e: any) { console.error(e); }
    try { refresh_disk_drive_rows(); } catch (e: any) {}

    // ---- Settings multi-input focus navigation (keyboard / gamepad / touch) ----
    // Focus affordance is CSS :hover / :focus only — no extra rings.
    var sd_nav_gp_raf: any = 0;
    var sd_nav_gp_prev: any = {};
    var sd_nav_gp_repeat_at: any = {};
    var sd_nav_last_el: any = null;

    is_settings_menu_open = function()
    {
        return document.body.classList.contains('menu-panel-open');
    };

    var sd_el_visible = function(el: any)
    {
        if(!el || !(el instanceof Element)) return false;
        if(el.closest('[hidden]')) return false;
        var style = window.getComputedStyle(el);
        if(style.display === 'none' || style.visibility === 'hidden') return false;
        var r = el.getBoundingClientRect();
        if(r.width > 0 && r.height > 0) return true;
        // Bootstrap custom switches: opacity:0 / z-index:-1 inputs often report 0×0.
        // Treat as visible when the switch track or settings row has a real box.
        if(el.matches && el.matches(
            'input.custom-control-input[type="checkbox"], input.custom-control-input[type="radio"], input.sd-switch'
        ))
        {
            var box = el.closest('.sd-switch, .custom-switch, .sd-row') as HTMLElement | null;
            if(box)
            {
                var br = box.getBoundingClientRect();
                return br.width > 0 && br.height > 0;
            }
        }
        return false;
    };

    var sd_is_disabled = function(el: any)
    {
        if(!el) return true;
        if(el.disabled) return true;
        if(el.getAttribute && el.getAttribute('aria-disabled') === 'true') return true;
        if(el.classList && el.classList.contains('disabled')) return true;
        return false;
    };

    var sd_open_dropdown_menu = function()
    {
        return document.querySelector(
            '.dropdown-menu.sd-dropdown-menu-centered.show, #navbar .dropdown-menu.show'
        ) as HTMLElement | null;
    };

    /** Lone Bootstrap switch in a settings row (no competing button/dropdown). */
    var sd_row_lone_switch = function(row: any): HTMLInputElement | null
    {
        if(!row || !row.querySelectorAll) return null;
        var boxes = row.querySelectorAll(
            'input.custom-control-input[type="checkbox"], input.sd-switch[type="checkbox"]'
        );
        if(boxes.length !== 1) return null;
        if(row.querySelector(
            'button:not([disabled]), select:not([disabled]), a[href], .dropdown-toggle'
        ))
            return null;
        return boxes[0] as HTMLInputElement;
    };

    /** Ensure a settings row can take focus so :focus-within paints like hover. */
    var sd_ensure_row_tabindex = function(row: any)
    {
        if(!row || !row.getAttribute) return;
        if(row.getAttribute('tabindex') === '-1') return;
        if(!row.hasAttribute('tabindex')) row.tabIndex = 0;
    };

    /**
     * Map a collected control to the element gamepad/keyboard should focus.
     * Lone switch rows focus the .sd-row (checkbox is opacity:0 / often 0×0).
     * Lone range rows (Audio output, Drive sounds) keep the slider, or the row
     * if the input itself is not a usable focus target.
     */
    var sd_focus_target_for = function(el: any): any
    {
        if(!el || !el.closest) return el;
        var row = el.closest('.sd-row') as HTMLElement | null;
        if(!row) return el;
        var lone = sd_row_lone_switch(row);
        if(lone && (el === lone || el === row || (el.tagName === 'LABEL')))
        {
            sd_ensure_row_tabindex(row);
            return row;
        }
        var tag = (el.tagName || '').toLowerCase();
        var type = (el.type || '').toLowerCase();
        if(tag === 'input' && type === 'range')
        {
            if(sd_el_visible(el) && el.getAttribute('tabindex') !== '-1' && !sd_is_disabled(el))
                return el;
            // Fallback: row carries :focus-within when the range reports 0×0.
            if(!row.querySelector('button:not([disabled]), select:not([disabled]), a[href], .dropdown-toggle'))
            {
                sd_ensure_row_tabindex(row);
                return row;
            }
        }
        return el;
    };

    var sd_collect_focusables = function()
    {
        var open_menu = sd_open_dropdown_menu();
        if(open_menu)
        {
            var items: any[] = [];
            open_menu.querySelectorAll('a.dropdown-item, button.dropdown-item').forEach(function(el: any) {
                if(!sd_is_disabled(el) && sd_el_visible(el)) items.push(el);
            });
            return items;
        }

        var root = document.getElementById('navbar');
        if(!root) return [];
        var list: any[] = [];
        var seen = new Set();

        var push = function(el: any) {
            if(!el || seen.has(el) || sd_is_disabled(el) || !sd_el_visible(el)) return;
            var tab = el.getAttribute('tabindex');
            if(tab === '-1') return;
            seen.add(el);
            list.push(el);
        };

        root.querySelectorAll('.sd-nav-item').forEach(push);

        var panel = root.querySelector('.sd-panel.active') as HTMLElement | null;
        if(panel)
        {
            var sel =
                'button:not([disabled]), a[href], input:not([type="hidden"]):not([type="file"]):not([disabled]), ' +
                'select:not([disabled]), textarea:not([disabled]), [tabindex="0"], [role="button"][tabindex="0"]';
            panel.querySelectorAll(sel).forEach(function(el: any) {
                // Skip Bootstrap switch labels; focus the row (or real control) instead.
                if(el.tagName === 'LABEL') return;
                var target = sd_focus_target_for(el);
                // Avoid listing both the invisible checkbox and its row.
                if(el !== target && el.matches && el.matches(
                    'input.custom-control-input[type="checkbox"], input.sd-switch[type="checkbox"]'
                ))
                {
                    push(target);
                    return;
                }
                push(target);
            });
            // Catch lone switch / slider rows whose inputs were skipped (0×0 / tabindex).
            panel.querySelectorAll('.sd-row').forEach(function(row: any) {
                if(seen.has(row)) return;
                var lone = sd_row_lone_switch(row);
                if(lone)
                {
                    sd_ensure_row_tabindex(row);
                    push(row);
                    return;
                }
                var ranges = row.querySelectorAll('input[type="range"]:not([disabled])');
                if(ranges.length === 1 && !row.querySelector(
                    'button:not([disabled]), select:not([disabled]), a[href], .dropdown-toggle'
                ))
                {
                    var range = ranges[0] as HTMLElement;
                    if(seen.has(range)) return;
                    if(sd_el_visible(range) && range.getAttribute('tabindex') !== '-1')
                        push(range);
                    else
                    {
                        sd_ensure_row_tabindex(row);
                        push(row);
                    }
                }
            });
        }
        return list;
    };

    var sd_zone_of = function(el: any)
    {
        if(!el) return 'content';
        if(el.closest && (
            el.closest('.sd-sidebar') ||
            el.closest('.sd-toolbar-resume') ||
            (el.classList && el.classList.contains('sd-nav-resume'))
        )) return 'sidebar';
        if(sd_open_dropdown_menu() && el.closest && el.closest('.dropdown-menu')) return 'dropdown';
        return 'content';
    };

    var sd_focus_el = function(el: any)
    {
        if(!el || typeof el.focus !== 'function') return;
        el = sd_focus_target_for(el) || el;
        try {
            el.focus({preventScroll: false});
        } catch (e: any) {
            try { el.focus(); } catch (e2: any) {}
        }
        sd_nav_last_el = el;
        try {
            if(typeof el.scrollIntoView === 'function')
                el.scrollIntoView({block: 'nearest', inline: 'nearest'});
        } catch (e: any) {}
    };

    var sd_move_focus = function(delta: any, zone_lock: any)
    {
        var items = sd_collect_focusables();
        if(items.length === 0) return;
        if(zone_lock)
        {
            items = items.filter(function(el: any) { return sd_zone_of(el) === zone_lock; });
            if(items.length === 0) return;
        }
        var active = document.activeElement as any;
        var idx = items.indexOf(active);
        if(idx < 0 && sd_nav_last_el) idx = items.indexOf(sd_nav_last_el);
        if(idx < 0) idx = delta > 0 ? -1 : 0;
        var next = (idx + delta + items.length * 8) % items.length;
        sd_focus_el(items[next]);
    };

    var sd_jump_zone = function(to_zone: any)
    {
        var items = sd_collect_focusables().filter(function(el: any) {
            return sd_zone_of(el) === to_zone;
        });
        if(items.length === 0) return;
        if(to_zone === 'sidebar')
        {
            var active_nav = items.find(function(el: any) {
                return el.classList && el.classList.contains('active');
            });
            sd_focus_el(active_nav || items[0]);
            return;
        }
        sd_focus_el(items[0]);
    };

    /** Flip a checkbox so jQuery/native change handlers always run. */
    var sd_toggle_checkbox = function(input: any)
    {
        if(!input) return;
        // Programmatic click toggles checked and fires click+change (Bootstrap + jQuery).
        try { input.click(); }
        catch (_e)
        {
            input.checked = !input.checked;
            try {
                input.dispatchEvent(new Event('change', { bubbles: true }));
            } catch (_e2) { /* ignore */ }
        }
    };

    /**
     * Resolve the control A / Enter / row-pointer should activate.
     * Empty switch labels are unreliable hit targets — prefer the checkbox itself
     * or the lone switch in the focused row.
     */
    var sd_resolve_activate_control = function(el: any): any
    {
        if(!el) return null;
        var tag = (el.tagName || '').toLowerCase();
        if(tag === 'input')
        {
            var type = (el.type || '').toLowerCase();
            if(type === 'checkbox' || type === 'radio') return el;
            return el;
        }
        if(tag === 'label')
        {
            var for_id = el.getAttribute && el.getAttribute('for');
            if(for_id)
            {
                var tied = document.getElementById(for_id);
                if(tied) return tied;
            }
            var nested = el.querySelector && el.querySelector('input[type="checkbox"], input[type="radio"]');
            if(nested) return nested;
        }
        if(el.closest)
        {
            var row = el.closest('.sd-row');
            var lone = sd_row_lone_switch(row);
            if(lone) return lone;
            var sw = el.closest('.sd-switch, .custom-switch');
            if(sw)
            {
                var box = sw.querySelector('input[type="checkbox"], input[type="radio"]');
                if(box) return box;
            }
        }
        return el;
    };

    var sd_activate_focused = function()
    {
        var el = document.activeElement as any;
        if(!el || !is_settings_menu_open()) return;
        if(el.classList && el.classList.contains('sd-nav-item'))
        {
            el.click();
            return;
        }
        var target = sd_resolve_activate_control(el) || el;
        // add_click binds pointerup only — programmatic click never fires Soft
        // reset / Hard reset / Save state / etc. Prefer the app_*_click handler.
        var app_fn = target.id && (window as any).app && (window as any).app[target.id + '_click'];
        if(typeof app_fn === 'function')
        {
            app_fn();
            return;
        }
        var tag = (target.tagName || '').toLowerCase();
        if(tag === 'input')
        {
            var type = (target.type || '').toLowerCase();
            if(type === 'checkbox' || type === 'radio')
            {
                sd_toggle_checkbox(target);
                return;
            }
            if(type === 'range') return;
            // text/search: leave caret; Enter does nothing special
            return;
        }
        if(tag === 'a' || tag === 'button' || target.getAttribute('role') === 'button')
        {
            target.click();
        }
    };

    var sd_settings_escape = function()
    {
        var open_menu = sd_open_dropdown_menu();
        if(open_menu)
        {
            var cancel = open_menu.querySelector('.sd-dropdown-cancel') as HTMLElement | null;
            if(cancel) { cancel.click(); return; }
            try { hide_open_sd_dropdowns(); } catch (e: any) {}
            return;
        }
        $('#navbar').collapse('hide');
    };

    is_settings_text_field_active = function()
    {
        var el = document.activeElement as any;
        if(!el || !el.closest) return false;
        // Search / filters live in #navbar. Define-the-action and other editors
        // are Bootstrap modals outside #navbar while menu-panel-open stays set —
        // without recognising .modal.show, handle_settings_keydown preventDefaults
        // every key (caret blinks, typing does nothing).
        if(!el.closest('#navbar') && !el.closest('.modal.show')) return false;
        var tag = (el.tagName || '').toLowerCase();
        if(tag === 'textarea') return true;
        if(tag !== 'input') return false;
        var type = (el.type || 'text').toLowerCase();
        return type === 'text' || type === 'search' || type === 'password' || type === 'email' || type === 'url' || type === 'number';
    };

    handle_settings_keydown = function(e: any)
    {
        if(!is_settings_menu_open()) return false;

        var key = e.key;
        var in_text = is_settings_text_field_active();
        var open_menu = sd_open_dropdown_menu();

        if(in_text)
        {
            if(key === 'Escape')
            {
                e.preventDefault();
                e.stopPropagation();
                (document.activeElement as any)?.blur?.();
                steamos_settings_focus();
                return true;
            }
            if(key === 'Tab')
            {
                e.preventDefault();
                e.stopPropagation();
                sd_move_focus(e.shiftKey ? -1 : 1, null);
                return true;
            }
            // Allow typing / caret arrows in search fields.
            return true;
        }

        if(key === 'Escape')
        {
            e.preventDefault();
            e.stopPropagation();
            sd_settings_escape();
            return true;
        }
        if(key === 'Tab')
        {
            e.preventDefault();
            e.stopPropagation();
            sd_move_focus(e.shiftKey ? -1 : 1, null);
            return true;
        }
        if(key === 'ArrowDown' || key === 'ArrowUp')
        {
            e.preventDefault();
            e.stopPropagation();
            // Open centred picker: capture-phase handler owns Up/Down (stops Bootstrap
            // _dataApiKeydownHandler from also stepping — that skipped every other row).
            if(open_menu) return true;
            var zone = sd_zone_of(document.activeElement);
            sd_move_focus(key === 'ArrowDown' ? 1 : -1, zone);
            return true;
        }
        if((key === 'ArrowLeft' || key === 'ArrowRight')
            && typeof medium_run_carousel_handle_key === 'function'
            && medium_run_carousel_handle_key(key))
        {
            e.preventDefault();
            e.stopPropagation();
            return true;
        }
        if(key === 'ArrowLeft')
        {
            e.preventDefault();
            e.stopPropagation();
            if(open_menu)
            {
                sd_move_focus(-1, 'dropdown');
            }
            else if(sd_zone_of(document.activeElement) === 'content')
            {
                sd_jump_zone('sidebar');
            }
            else
            {
                sd_move_focus(-1, 'sidebar');
            }
            return true;
        }
        if(key === 'ArrowRight')
        {
            e.preventDefault();
            e.stopPropagation();
            if(open_menu)
            {
                sd_move_focus(1, 'dropdown');
            }
            else if(sd_zone_of(document.activeElement) === 'sidebar')
            {
                sd_jump_zone('content');
            }
            else
            {
                sd_move_focus(1, 'content');
            }
            return true;
        }
        if(key === 'Enter' || key === ' ')
        {
            // Let native activation fire for buttons/checkboxes/links; still stop emulator path.
            e.stopPropagation();
            // Space on buttons needs preventDefault to avoid page scroll; click still fires.
            var el = document.activeElement as any;
            var tag = (el && el.tagName || '').toLowerCase();
            var on_switch_row = !!(el && el.classList && el.classList.contains('sd-row')
                && sd_row_lone_switch(el));
            if(key === ' ' && tag === 'button')
            {
                e.preventDefault();
                sd_activate_focused();
            }
            else if(key === 'Enter' && el && el.classList && el.classList.contains('sd-nav-item'))
            {
                e.preventDefault();
                sd_activate_focused();
            }
            else if(key === 'Enter' && tag === 'input' && (el.type || '').toLowerCase() === 'checkbox')
            {
                e.preventDefault();
                sd_activate_focused();
            }
            else if(on_switch_row && (key === 'Enter' || key === ' '))
            {
                // Focus sits on the row (not the opacity:0 checkbox).
                e.preventDefault();
                sd_activate_focused();
            }
            return true;
        }
        // Swallow other keys so they don't reach the emulator while settings are open.
        e.preventDefault();
        e.stopPropagation();
        return true;
    };

    // D-pad + left stick via the same SDL/standard path as in-game movement
    // (hat d-pad, remapped axes) — never raw axes alone.
    var sd_gamepad_dir = function(gp: any)
    {
        var stick = read_gamepad_stick(gp);
        return {
            x: stick.left ? -1 : stick.right ? 1 : 0,
            y: stick.up ? -1 : stick.down ? 1 : 0,
        };
    };

    var sd_gamepad_edge = function(id: any, name: any, pressed: any, now: any, repeat_ms: any)
    {
        var key = id + ':' + name;
        var was = !!sd_nav_gp_prev[key];
        sd_nav_gp_prev[key] = pressed;
        if(!pressed)
        {
            delete sd_nav_gp_repeat_at[key];
            return false;
        }
        if(!was)
        {
            sd_nav_gp_repeat_at[key] = now + 320;
            return true;
        }
        if(now >= (sd_nav_gp_repeat_at[key] || 0))
        {
            sd_nav_gp_repeat_at[key] = now + (repeat_ms || 140);
            return true;
        }
        return false;
    };

    var sd_poll_settings_gamepads = function()
    {
        if(!is_settings_menu_open())
        {
            sd_nav_gp_raf = 0;
            return;
        }
        var pads: any = null;
        try { pads = navigator.getGamepads(); } catch (e: any) { pads = null; }
        var now = performance.now();
        var start_toggled = false;
        if(pads)
        {
            for(var i = 0; i < pads.length; i++)
            {
                var gp = pads[i];
                if(!gp) continue;
                var id = String(gp.index);
                var dir = sd_gamepad_dir(gp);
                if(sd_gamepad_edge(id, 'up', dir.y < 0, now, 140))
                {
                    var zoneU = sd_open_dropdown_menu() ? 'dropdown' : sd_zone_of(document.activeElement);
                    sd_move_focus(-1, zoneU);
                }
                if(sd_gamepad_edge(id, 'down', dir.y > 0, now, 140))
                {
                    var zoneD = sd_open_dropdown_menu() ? 'dropdown' : sd_zone_of(document.activeElement);
                    sd_move_focus(1, zoneD);
                }
                if(sd_gamepad_edge(id, 'left', dir.x < 0, now, 180))
                {
                    if(typeof medium_run_carousel_handle_key === 'function' && medium_run_carousel_handle_key('ArrowLeft'))
                    {
                        /* carousel consumed the move */
                    }
                    else if(sd_open_dropdown_menu()) sd_move_focus(-1, 'dropdown');
                    else if(sd_zone_of(document.activeElement) === 'content') sd_jump_zone('sidebar');
                    else sd_move_focus(-1, 'sidebar');
                }
                if(sd_gamepad_edge(id, 'right', dir.x > 0, now, 180))
                {
                    if(typeof medium_run_carousel_handle_key === 'function' && medium_run_carousel_handle_key('ArrowRight'))
                    {
                        /* carousel consumed the move */
                    }
                    else if(sd_open_dropdown_menu()) sd_move_focus(1, 'dropdown');
                    else if(sd_zone_of(document.activeElement) === 'sidebar') sd_jump_zone('content');
                    else sd_move_focus(1, 'content');
                }
                // Confirm = SDL a / standard 0; cancel = SDL b / standard 1.
                if(sd_gamepad_edge(id, 'a', gamepad_confirm_pressed(gp), now, 99999))
                    sd_activate_focused();
                if(sd_gamepad_edge(id, 'b', gamepad_cancel_pressed(gp), now, 99999))
                    sd_settings_escape();
                // Start/Back: share edge state with in-game poll so the open press
                // does not immediately close after nav starts (emu loop is halted).
                var live = gamepad_live_key(gp);
                var start = gamepad_menu_button_pressed(gp);
                var start_was = !!gamepad_menu_prev[live];
                gamepad_menu_prev[live] = start;
                if(start && !start_was && !start_toggled)
                {
                    start_toggled = true;
                    toggle_pause_settings_from_gamepad();
                }
            }
        }
        try { try_restore_gamepad_ports(); } catch (e: any) {}
        sd_nav_gp_raf = requestAnimationFrame(sd_poll_settings_gamepads);
    };

    sd_start_gamepad_nav = function()
    {
        if(sd_nav_gp_raf) return;
        sd_nav_gp_prev = {};
        sd_nav_gp_repeat_at = {};
        sd_nav_gp_raf = requestAnimationFrame(sd_poll_settings_gamepads);
    };

    sd_stop_gamepad_nav = function()
    {
        if(sd_nav_gp_raf) cancelAnimationFrame(sd_nav_gp_raf);
        sd_nav_gp_raf = 0;
        sd_nav_gp_prev = {};
        sd_nav_gp_repeat_at = {};
    };

    steamos_settings_focus = function() {
        if(!is_settings_menu_open())
        {
            const nav = document.getElementById('navbar');
            if(nav) { try { nav.focus({preventScroll:true}); } catch (e: any) {} }
            return;
        }
        var items = sd_collect_focusables();
        if(sd_nav_last_el && items.indexOf(sd_nav_last_el) >= 0)
        {
            sd_focus_el(sd_nav_last_el);
            return;
        }
        var active_nav = items.find(function(el: any) {
            return el.classList && el.classList.contains('sd-nav-item') && el.classList.contains('active');
        });
        sd_focus_el(active_nav || items[0] || document.getElementById('navbar'));
    };

    // Touch / pointer: focusing the control applies the same :focus (= hover) styles.
    // Switch rows: empty labels rarely hit — focus/toggle the checkbox from the row.
    (function bind_settings_pointer_focus() {
        var root = document.getElementById('navbar');
        if(!root) return;
        root.addEventListener('pointerdown', function(ev: any) {
            if(!is_settings_menu_open()) return;
            var t = ev.target as Element | null;
            if(!t || !t.closest) return;
            // Never steal gestures from open picker / range thumb drag.
            if(t.closest('#sd-dropdown-shim, .dropdown-menu.sd-dropdown-menu-centered, input[type="range"]'))
                return;
            var hit = t.closest(
                'button, a.dropdown-item, a.sd-btn, input, select, textarea, [tabindex="0"], .sd-nav-item'
            ) as HTMLElement | null;
            if(!hit)
            {
                var row = t.closest('.sd-row') as HTMLElement | null;
                var lone = sd_row_lone_switch(row);
                if(lone && row)
                {
                    sd_ensure_row_tabindex(row);
                    hit = row;
                }
                else
                {
                    var lab = t.closest('label.custom-control-label') as HTMLElement | null;
                    if(lab)
                    {
                        var resolved = sd_focus_target_for(sd_resolve_activate_control(lab) || lab);
                        if(resolved) hit = resolved;
                    }
                }
            }
            else
            {
                hit = sd_focus_target_for(hit) || hit;
            }
            if(!hit || sd_is_disabled(hit)) return;
            if(hit.getAttribute('tabindex') === '-1') return;
            if((hit as any).tagName === 'INPUT' && ((hit as any).type || '').toLowerCase() === 'file') return;
            // iOS: programmatic focus in pointerdown often suppresses the following click,
            // so Bootstrap sd-dropdown toggles, switches, and item picks never fire. Record only.
            if(ev.pointerType === 'touch')
            {
                sd_nav_last_el = hit;
                return;
            }
            // Mouse/pen: focus drives hover-parity styles without killing click.
            try { hit.focus({preventScroll: true}); } catch (e: any) { try { hit.focus(); } catch (e2: any) {} }
            sd_nav_last_el = hit;
        }, true);
        // Row pointer: flip the lone switch when the click misses the control hit box.
        // CSS puts a real near-invisible input on top of the track (label is visual-only).
        root.addEventListener('click', function(ev: any) {
            if(!is_settings_menu_open()) return;
            var t = ev.target as Element | null;
            if(!t || !t.closest) return;
            if(t.closest('button, a, select, textarea, input, label[for], .dropdown-menu')) return;
            var row = t.closest('.sd-row') as HTMLElement | null;
            var lone = sd_row_lone_switch(row);
            if(!lone || !row || sd_is_disabled(lone)) return;
            ev.preventDefault();
            ev.stopPropagation();
            sd_ensure_row_tabindex(row);
            sd_nav_last_el = row;
            sd_toggle_checkbox(lone);
        }, true);

        // iOS range: parent touch-action:pan-y + overflow scroll often ignore native
        // thumb drags. Drive value from pointer geometry and fire input/change.
        var range_from_client_x = function(range: HTMLInputElement, clientX: number)
        {
            var rect = range.getBoundingClientRect();
            if(rect.width <= 0) return;
            var min = parseFloat(range.min || '0');
            var max = parseFloat(range.max || '100');
            var stepAttr = range.step;
            var step = (!stepAttr || stepAttr === 'any') ? 0 : parseFloat(stepAttr);
            var ratio = (clientX - rect.left) / rect.width;
            if(ratio < 0) ratio = 0;
            if(ratio > 1) ratio = 1;
            var value = min + (max - min) * ratio;
            if(step > 0)
            {
                value = Math.round((value - min) / step) * step + min;
                // Avoid float noise (e.g. 0.01 steps).
                var decimals = (String(step).split('.')[1] || '').length;
                if(decimals > 0) value = parseFloat(value.toFixed(decimals));
            }
            if(value < min) value = min;
            if(value > max) value = max;
            var next = String(value);
            if(range.value === next) return;
            range.value = next;
            try { range.dispatchEvent(new Event('input', { bubbles: true })); } catch (_e) {}
            try { range.dispatchEvent(new Event('change', { bubbles: true })); } catch (_e2) {}
        };
        var active_range: HTMLInputElement | null = null;
        root.addEventListener('pointerdown', function(ev: any) {
            if(!is_settings_menu_open()) return;
            if(ev.pointerType && ev.pointerType !== 'touch' && ev.pointerType !== 'pen') return;
            var t = ev.target as Element | null;
            if(!t || !t.closest) return;
            var range = t.closest('input[type="range"]') as HTMLInputElement | null;
            if(!range || range.disabled) return;
            active_range = range;
            try { range.setPointerCapture(ev.pointerId); } catch (_e) {}
            range_from_client_x(range, ev.clientX);
            ev.preventDefault();
        }, { capture: true, passive: false } as any);
        root.addEventListener('pointermove', function(ev: any) {
            if(!active_range) return;
            range_from_client_x(active_range, ev.clientX);
            ev.preventDefault();
        }, { capture: true, passive: false } as any);
        var end_range = function(ev: any) {
            if(!active_range) return;
            try { active_range.releasePointerCapture(ev.pointerId); } catch (_e) {}
            active_range = null;
        };
        root.addEventListener('pointerup', end_range, true);
        root.addEventListener('pointercancel', end_range, true);
    })();

    add_click("button_show_menu", function() {
        $('#navbar').collapse('toggle');
    });

    // Floating chrome stays visible; no fade-out (replaces old burger fade).
    burger_time_out_handle=null
    burger_button=null;
    menu_button_fade_in = function () {
        if(burger_button == null)
        {
            burger_button = $("#button_show_menu");
        }
        burger_button.stop(true, true).css("opacity", 1);
    };
    menu_button_fade_in();
    set_menu_toggle_icon(false);



    show_drive_config = (c: any)=>{

        let drv8_connected = wasm_get_config("DRIVE_CONNECT",8)==1;
        let drv9_connected = wasm_get_config("DRIVE_CONNECT",9)==1;

        sync_floppy_drive_count_button(drv8_connected && drv9_connected ? 2 : 1);
        $('#div_drives').html(`
            ${drv8_connected?"<span style='display:inline-block'>Drive 8 <svg style='width:1.5em;height:1.5em'><use xlink:href='img/sprites.svg#floppy_cable'/></svg></span>":""} 
            ${drv9_connected?"<span style='display:inline-block'>Drive 9 <svg style='width:1.5em;height:1.5em'><use xlink:href='img/sprites.svg#floppy_cable'/></svg></span><br>"
                +"<b style='color:#d2691e'>WARNING</b> — Most modern disk-based demos require a single drive on the bus. These demos are not compatible with two drives connected.":""} 
            ${local_storage_get('vc1541_rom.bin')==null?"<span>1541 ROM</span> is missing. Provide one under Firmware to connect floppy drives.":""}
        `);
        document.getElementById("button_floppy_drive_count").disabled = local_storage_get('vc1541_rom.bin')==null;
        try { refresh_disk_drive_rows(); } catch (e: any) {}
    }

set_floppy_drive_count(load_setting('floppy_drive_count', '1'));


function floppy_drive_count_key(value: any): string {
    var raw = String(value == null ? '' : value).trim().toLowerCase();
    if(raw === '2' || raw === 'two') return 'two';
    return 'one';
}
function floppy_drive_count_label(value: any): string {
    var key = floppy_drive_count_key(value);
    var menu = document.getElementById('choose_floppy_drive_count');
    if(menu)
    {
        var items = menu.querySelectorAll('a.dropdown-item');
        for(var i = 0; i < items.length; i++)
        {
            if((items[i] as HTMLElement).getAttribute('data-value') === key)
                return (items[i].textContent || key).trim() || key;
        }
    }
    return key === 'two' ? 'Two' : 'One';
}
function sync_floppy_drive_count_button(drive_count: any) {
    var key = floppy_drive_count_key(drive_count);
    var btn = document.getElementById('button_floppy_drive_count');
    if(btn)
    {
        btn.setAttribute('data-value', key);
        btn.textContent = floppy_drive_count_label(key);
    }
}
function set_floppy_drive_count(drive_count: any) {
    var count = floppy_drive_count_key(drive_count) === 'two' ? 2 : 1;
    sync_floppy_drive_count_button(count);
    wasm_configure("DRIVE9_CONNECT",  count==2);
    show_drive_config();
    try { refresh_disk_drive_rows(); } catch (e: any) {}
}
$('#choose_floppy_drive_count a').click(function () 
{
    let drive_count_text=$(this).attr('data-value') || $(this).text();
    let drive_count=floppy_drive_count_key(drive_count_text) === 'one' ? 1 : 2;
    set_floppy_drive_count(drive_count);
    save_setting('floppy_drive_count',drive_count);
    steamos_settings_focus();
});




    // Legacy gear opened modal_settings; controls now live in the SteamOS panel.
    if(document.getElementById('button_settings')) {
        add_click("button_settings", function() {
            steamos_show_section('about');
            $('#navbar').collapse('show');
        });
    }

//------ RetroShell console (modeled after vAmigaWeb / vAmigaNet, touch-enabled)
// NOTE: the key codes below must match the RSKEY enum order of the VirtualC64
// core (RetroShellTypes.h). VirtualC64 has no PAGE_UP / PAGE_DOWN keys.
const RSKEY = {UP:0,DOWN:1,LEFT:2,RIGHT:3,DEL:4,CUT:5,BACKSPACE:6,HOME:7,END:8,TAB:9,RETURN:10,CR:11};
const RSH_SENTINEL = ' ';
let retro_shell_bound = false;
// active console, tracked via MSG_RSH_DEBUGGER: 'commander' or 'debugger'
retro_shell_console_mode = 'commander';

let retro_shell_base_text = '';
let retro_shell_cursor_pos = 0;

function retro_shell_render()
{
    let pre = document.getElementById('retro_shell_textarea');
    if(pre == null) return;
    let text = retro_shell_base_text;
    let i = retro_shell_cursor_pos;
    // rebuild via DOM so text is safely escaped and the cursor is its own span
    // (a real underscore cursor that blinks via CSS without hiding the glyph)
    pre.textContent = '';
    if(i >= 0 && i < text.length && text[i] !== '\n')
    {
        pre.appendChild(document.createTextNode(text.slice(0, i)));
        let cur = document.createElement('span');
        cur.className = 'rsh-cursor';
        cur.textContent = text[i];
        pre.appendChild(cur);
        pre.appendChild(document.createTextNode(text.slice(i + 1)));
    }
    else
    {
        pre.textContent = text;
    }
    pre.scrollTop = pre.scrollHeight;
}

update_retro_shell = function()
{
    if(typeof wasm_retro_shell_get_text === 'undefined')
        return;
    let rel = wasm_retro_shell_get_cursor();
    retro_shell_base_text = wasm_retro_shell_get_text();
    // text() appends a trailing space after the input line, so the cursor cell
    // is at length + rel - 1 (matches the core's cursor, not one cell further)
    let pos = retro_shell_base_text.length + rel - 1;
    if(pos < 0) pos = 0;
    retro_shell_cursor_pos = pos;
    // colorize by active console (tracked via MSG_RSH_DEBUGGER)
    let pre = document.getElementById('retro_shell_textarea');
    if(pre != null)
    {
        pre.setAttribute('data-rsh-mode', retro_shell_console_mode || 'commander');
    }
    retro_shell_render();
}

function retro_shell_focus_input()
{
    let cap = document.getElementById('retro_shell_capture');
    if(cap == null) return;
    cap.value = RSH_SENTINEL;
    cap.focus();
    try { cap.setSelectionRange(RSH_SENTINEL.length, RSH_SENTINEL.length); } catch (e: any){}
}

function retro_shell_beforeinput(e: any)
{
    e.preventDefault();
    switch(e.inputType)
    {
        case 'insertText':
        case 'insertFromPaste':
            if(e.data) for(const ch of e.data) wasm_retro_shell_press_key(ch.charCodeAt(0));
            break;
        case 'insertLineBreak':
        case 'insertParagraph':
            wasm_retro_shell_press_special(RSKEY.RETURN, 0);
            break;
        case 'deleteContentBackward':
        case 'deleteWordBackward':
        case 'deleteSoftLineBackward':
            wasm_retro_shell_press_special(RSKEY.BACKSPACE, 0);
            break;
        case 'deleteContentForward':
            wasm_retro_shell_press_special(RSKEY.DEL, 0);
            break;
    }
    update_retro_shell();
}

function retro_shell_keydown(e: any)
{
    // characters, Enter and Backspace are handled via the beforeinput event
    // so that soft keyboards on iOS/Android work; here we only handle keys
    // that do not emit input events.
    if(e.ctrlKey)
    {
        if(e.key == 'k') wasm_retro_shell_press_special(RSKEY.CUT, 0);
        else if(e.key == 'a') wasm_retro_shell_press_special(RSKEY.HOME, 0);
        else if(e.key == 'e') wasm_retro_shell_press_special(RSKEY.END, 0);
        else return;
        e.preventDefault();
        update_retro_shell();
        return;
    }
    switch(e.key)
    {
        case 'ArrowUp':    wasm_retro_shell_press_special(RSKEY.UP, 0); break;
        case 'ArrowDown':  wasm_retro_shell_press_special(RSKEY.DOWN, 0); break;
        case 'ArrowLeft':  wasm_retro_shell_press_special(RSKEY.LEFT, 0); break;
        case 'ArrowRight': wasm_retro_shell_press_special(RSKEY.RIGHT, 0); break;
        case 'Home':       wasm_retro_shell_press_special(RSKEY.HOME, 0); break;
        case 'End':        wasm_retro_shell_press_special(RSKEY.END, 0); break;
        case 'Delete':     wasm_retro_shell_press_special(RSKEY.DEL, 0); break;
        case 'Tab':        wasm_retro_shell_press_special(RSKEY.TAB, e.shiftKey ? 1 : 0); break;
        // physical keyboards report these reliably; preventDefault below stops
        // the follow-up beforeinput event, so there is no double input. Soft
        // keyboards report key === 'Unidentified' here and fall through to the
        // beforeinput handler instead.
        case 'Enter':      wasm_retro_shell_press_special(RSKEY.RETURN, e.shiftKey ? 1 : 0); break;
        case 'Backspace':  wasm_retro_shell_press_special(RSKEY.BACKSPACE, 0); break;
        default:
            // physical keyboards deliver printable characters reliably here as a
            // single-character e.key; handle them directly and preventDefault
            // below so the follow-up beforeinput does not double-insert. Soft
            // keyboards report key === 'Unidentified' (length > 1) and fall
            // through to the beforeinput handler instead.
            if(e.key && e.key.length === 1 && !e.metaKey && !e.altKey) {
                wasm_retro_shell_press_key(e.key.charCodeAt(0));
                break;
            }
            return; // let beforeinput handle it (soft keyboards, IME, ...)
    }
    e.preventDefault();
    update_retro_shell();
}

function retro_shell_button_action(a: any)
{
    switch(a)
    {
        case 'up':        wasm_retro_shell_press_special(RSKEY.UP, 0); break;
        case 'down':      wasm_retro_shell_press_special(RSKEY.DOWN, 0); break;
        case 'left':      wasm_retro_shell_press_special(RSKEY.LEFT, 0); break;
        case 'right':     wasm_retro_shell_press_special(RSKEY.RIGHT, 0); break;
        case 'home':      wasm_retro_shell_press_special(RSKEY.HOME, 0); break;
        case 'end':       wasm_retro_shell_press_special(RSKEY.END, 0); break;
        case 'tab':       wasm_retro_shell_press_special(RSKEY.TAB, 0); break;
        case 'backspace': wasm_retro_shell_press_special(RSKEY.BACKSPACE, 0); break;
        case 'clear':
            // discard the current input line, then run the 'clear' command
            wasm_retro_shell_press_special(RSKEY.CR, 0);
            for(const ch of 'clear') wasm_retro_shell_press_key(ch.charCodeAt(0));
            wasm_retro_shell_press_special(RSKEY.RETURN, 0);
            break;
        case 'return':    wasm_retro_shell_press_special(RSKEY.RETURN, 0); break;
    }
    update_retro_shell();
    retro_shell_focus_input();
}

function retro_shell_bind()
{
    if(retro_shell_bound) return;
    let cap = document.getElementById('retro_shell_capture');
    let disp = document.getElementById('retro_shell_textarea');
    if(cap == null || disp == null) return;
    cap.addEventListener('beforeinput', retro_shell_beforeinput);
    cap.addEventListener('keydown', retro_shell_keydown);
    // restore the sentinel char so backspace keeps firing on empty input
    cap.addEventListener('input', function() {
        if(cap.value !== RSH_SENTINEL) {
            cap.value = RSH_SENTINEL;
            try { cap.setSelectionRange(RSH_SENTINEL.length, RSH_SENTINEL.length); } catch (e: any){}
        }
    });
    // tapping the output summons the soft keyboard by focusing the capture field
    disp.addEventListener('click', retro_shell_focus_input);
    document.querySelectorAll('#retro_shell_buttons [data-rsh]').forEach(function(btn: any) {
        // press/release animation (same as the on-screen action buttons)
        btn.addEventListener('pointerdown', function(e: any) {
            e.preventDefault(); // keep focus on the capture field
            btn.setAttribute('key-state', 'pressed');
        });
        let release = function() { btn.setAttribute('key-state', ''); };
        btn.addEventListener('pointerup', release);
        btn.addEventListener('pointerleave', release);
        btn.addEventListener('pointercancel', release);
        btn.addEventListener('click', function() { retro_shell_button_action(btn.getAttribute('data-rsh')); });
    });
    retro_shell_bound = true;
}

// prevent the iOS/iPadOS page rubber-band from dragging the whole overlay up
// and down; allow native scrolling only inside the console output and only
// when it actually overflows
function retro_shell_touchmove(e: any)
{
    let pre = document.getElementById('retro_shell_textarea');
    if(pre && pre.contains(e.target) && pre.scrollHeight > pre.clientHeight) return;
    e.preventDefault();
}

$('#modal_retro_shell').on('shown.bs.modal', function() {
    document.body.classList.add('retro-shell-open');
    // this overlay is chrome-less and meant to coexist with the top navbar, so
    // disable Bootstrap's focus trap; otherwise it steals focus back from the
    // navbar's native <select> port pickers and their dropdown never opens
    $(document).off('focusin.bs.modal');
    let m = document.getElementById('modal_retro_shell');
    if(m) m.addEventListener('touchmove', retro_shell_touchmove, {passive:false});
    retro_shell_bind();
    retro_shell_focus_input();
    update_retro_shell();
});

$('#modal_retro_shell').on('hidden.bs.modal', function() {
    document.body.classList.remove('retro-shell-open');
    let m = document.getElementById('modal_retro_shell');
    if(m) m.removeEventListener('touchmove', retro_shell_touchmove, {passive:false});
});

    $('#modal_settings').on('show.bs.modal', function() 
    {    
        show_drive_config();
        try { refresh_disk_drive_rows(); } catch (e: any) {}

        try
        {
            show_browser_storage_info();
        } catch (e: any){
            console.error(e);
        }  
    });

  show_browser_storage_info = async function() {
        async function isStoragePersisted() {
            return await navigator.storage && navigator.storage.persisted &&
            navigator.storage.persisted();
        }
        if(navigator.storage && navigator.storage.persist && !await navigator.storage.persisted())
            await navigator.storage.persist();

        function set_storage_value(id: string, text: string) {
            const el = document.getElementById(id);
            if(el) el.textContent = text;
        }

        if (navigator.storage && navigator.storage.estimate) {
            const estimation = await navigator.storage.estimate();
            const quotaMb = Math.round((estimation.quota || 0) / 1024 / 1024);
            const usedMb = Math.round((estimation.usage || 0) / 1024 / 1024);
            const freeMb = Math.round(((estimation.quota || 0) - (estimation.usage || 0)) / 1024 / 1024);
            set_storage_value('storage_available_value', quotaMb + ' MB');
            set_storage_value('storage_used_value', usedMb + ' MB');
            set_storage_value('storage_free_value', freeMb + ' MB');
        } else {
            set_storage_value('storage_available_value', '—');
            set_storage_value('storage_used_value', '—');
            set_storage_value('storage_free_value', '—');
        }

        const help = document.getElementById('storage_info');
        if(help) {
            help.textContent = await isStoragePersisted()
                ? 'Persistent storage enabled. Data will not be cleared automatically.'
                : 'Persistent storage disabled. Data may be cleared automatically if storage is low.';
        }
    }


//----
    symbolic_mapping_switch = $('#symbolic_mapping_switch');
    use_symbolic_map=load_setting('use_symbolic_map', true);
    symbolic_mapping_switch.prop('checked', use_symbolic_map);
    symbolic_mapping_switch.change( function() {
        use_symbolic_map=this.checked;
        save_setting('use_symbolic_map', use_symbolic_map);
    });

//----
    auto_selecting_app_title_switch = $('#auto_selecting_app_title_switch');
    auto_selecting_app_title=load_setting('auto_selecting_app_title', true);
    auto_selecting_app_title_switch.prop('checked', auto_selecting_app_title);
    auto_selecting_help = ()=>{
        if(auto_selecting_app_title)
            {
                $("#auto_select_on_help").show();
                $("#auto_select_off_help").hide();
            }
            else
            {
                $("#auto_select_on_help").hide();
                $("#auto_select_off_help").show();
            }    
    }
    auto_selecting_help();


    auto_selecting_app_title_switch.change( function() {
        auto_selecting_app_title=this.checked;
        save_setting('auto_selecting_app_title', auto_selecting_app_title);
        auto_selecting_help();
    });
//----
    movable_action_buttons_in_settings_switch = $('#movable_action_buttons_in_settings_switch');
    movable_action_buttons=load_setting('movable_action_buttons', true);

    movable_action_buttons_in_settings_switch.prop('checked', movable_action_buttons);
    movable_action_buttons_in_settings_switch.change( function() {
        movable_action_buttons=this.checked;
        install_custom_keys();
        save_setting('movable_action_buttons', movable_action_buttons);
        set_move_action_buttons_label();
    });

    let set_move_action_buttons_label=()=>{
        $('#move_action_buttons_label_settings').html(
            movable_action_buttons ? 
            `Long-press an action button to enter edit mode. Movable by dragging. Action scripts cannot detect the button release state.`
            :
            `Action button positions are locked. Action scripts can detect the release state. Long-press edit gesture is disabled — use <span>+</span> in the top menu bar and choose a button from the list to edit.`
        );
    }
    set_move_action_buttons_label();


//----

  let normalize_vbk_choice = function (choice: any) {
        var c = String(choice == null ? '' : choice);
        // Migrate pre-UK label; element id is smartphone-like_text.
        if(c === 'smartphone like') return 'smartphone-like';
        // Stored keys stay lowercase; tolerate capitalised display text if saved.
        var lower = c.toLowerCase();
        if(lower === 'exact timing') return 'exact timing';
        if(lower === 'smartphone-like') return 'smartphone-like';
        if(lower === 'mix of both') return 'mix of both';
        return c;
    }
  let vbk_touch_label = function (choice: any) {
        var key = normalize_vbk_choice(choice);
        var menu = document.getElementById('choose_vbk_touch');
        if(menu)
        {
            var items = menu.querySelectorAll('a.dropdown-item');
            for(var i = 0; i < items.length; i++)
            {
                if((items[i] as HTMLElement).getAttribute('data-value') === key)
                    return (items[i].textContent || key).trim() || key;
            }
        }
        if(key === 'exact timing') return 'Exact timing';
        if(key === 'smartphone-like') return 'Smartphone-like';
        if(key === 'mix of both') return 'Mix of both';
        return key;
    }
  let set_vbk_choice = function (choice: any) {
        choice = normalize_vbk_choice(choice);
        var btn = document.getElementById('button_vbk_touch');
        if(btn)
        {
            btn.setAttribute('data-value', choice);
            btn.textContent = vbk_touch_label(choice);
        }
        current_vbk_touch=choice;
        save_setting("vbk_touch",choice);   

        for(el of document.querySelectorAll(".vbk_choice_text"))
        {
            el.style.display="none";
        }
        var help_id = choice.replaceAll(" ","_") + "_text";
        var help_el = document.getElementById(help_id);
        if(help_el) help_el.style.display="inherit";
    }
    current_vbk_touch=normalize_vbk_choice(load_setting("vbk_touch", "mix of both"));
    set_vbk_choice(current_vbk_touch);

    $(`#choose_vbk_touch a`).click(function () 
    {
        let choice=$(this).attr('data-value') || $(this).text();
        set_vbk_choice(choice);
        steamos_settings_focus();
    });
//---
let normalize_vjoy_choice = function (choice: any) {
    var c = String(choice == null ? '' : choice).trim();
    // Stored keys stay lowercase; tolerate capitalised display text if saved.
    var lower = c.toLowerCase();
    if(lower === 'base moves') return 'base moves';
    if(lower === 'base fixed on first touch') return 'base fixed on first touch';
    if(lower === 'stationary middle') return 'stationary middle';
    if(lower === 'stationary bottom') return 'stationary bottom';
    return c;
}
let vjoy_touch_label = function (choice: any) {
    var key = normalize_vjoy_choice(choice);
    var menu = document.getElementById('choose_vjoy_touch');
    if(menu)
    {
        var items = menu.querySelectorAll('a.dropdown-item');
        for(var i = 0; i < items.length; i++)
        {
            if((items[i] as HTMLElement).getAttribute('data-value') === key)
                return (items[i].textContent || key).trim() || key;
        }
    }
    if(key === 'base moves') return 'Base moves';
    if(key === 'base fixed on first touch') return 'Base fixed on first touch';
    if(key === 'stationary middle') return 'Stationary middle';
    if(key === 'stationary bottom') return 'Stationary bottom';
    return key;
}
let set_vjoy_choice = function (choice: any) {
    choice = normalize_vjoy_choice(choice);
    var btn = document.getElementById('button_vjoy_touch');
    if(btn)
    {
        btn.setAttribute('data-value', choice);
        btn.textContent = vjoy_touch_label(choice);
    }
    current_vjoy_touch=choice;
    
    let need_re_register=false;
    if(v_joystick != null)
    {
        need_re_register=true;
        unregister_v_joystick()
    }

    if(v_joystick != null)
    {
        v_joystick._stationaryBase=false;    
    }
    if(choice == "base moves")
    {
        stationaryBase = false;
        fixed_touch_joystick_base=false;
    }
    else if(choice == "base fixed on first touch")
    {
        stationaryBase = false;
        fixed_touch_joystick_base=true;
    }
    else if(choice.startsWith("stationary"))
    {
        stationaryBase = true;
        fixed_touch_joystick_base=true;
    }
    if(need_re_register)
    {
        register_v_joystick()
    }

    save_setting("vjoy_touch",choice);   

    for(el of document.querySelectorAll(".vjoy_choice_text"))
    {
        el.style.display="none";
    }
    let text_label=document.getElementById(choice.replaceAll(" ","_")+"_text");
    if(text_label !== null)
    {
        text_label.style.display="inherit";
    }
}
current_vjoy_touch=normalize_vjoy_choice(load_setting("vjoy_touch", "base moves"));
set_vjoy_choice(current_vjoy_touch);

$(`#choose_vjoy_touch a`).click(function () 
{
    let choice=$(this).attr('data-value') || $(this).text();
    set_vjoy_choice(choice);
    steamos_settings_focus();
});
//---
set_vjoy_dead_zone(load_setting('vjoy_dead_zone', 14));
function set_vjoy_dead_zone(vjoy_dead_zone: any) {
    rest_zone=vjoy_dead_zone;
    $("#button_vjoy_dead_zone").text(String(vjoy_dead_zone));
}
$('#choose_vjoy_dead_zone a').click(function () 
{
    var vjoy_dead_zone=$(this).text();
    set_vjoy_dead_zone(vjoy_dead_zone);
    save_setting('vjoy_dead_zone',vjoy_dead_zone);
    steamos_settings_focus();
});

//--
set_keycap_size(load_setting('keycap_size', '1.00'));
function set_keycap_size(keycap_size: any) {
    document.querySelector(':root').style.setProperty('--keycap_zoom', keycap_size);
    $("#button_keycap_size").text(String(keycap_size));
}
$('#choose_keycap_size a').click(function () 
{
    var keycap_size=$(this).text();
    set_keycap_size(keycap_size);
    save_setting('keycap_size',keycap_size);
    steamos_settings_focus();
});
//--
function normalize_keyboard_bottom_margin(value: any): string {
    var key = String(value == null ? '' : value).trim();
    if(key.toLowerCase() === 'auto') return 'auto';
    return key;
}
function keyboard_bottom_margin_label(value: any): string {
    var key = normalize_keyboard_bottom_margin(value);
    var menu = document.getElementById('choose_keyboard_bottom_margin');
    if(menu)
    {
        var items = menu.querySelectorAll('a.dropdown-item');
        for(var i = 0; i < items.length; i++)
        {
            if((items[i] as HTMLElement).getAttribute('data-value') === key)
                return (items[i].textContent || key).trim() || key;
        }
    }
    return key === 'auto' ? 'Auto' : key;
}
set_keyboard_bottom_margin(load_setting('keyboard_bottom_margin_', 'auto'));
function set_keyboard_bottom_margin(keyboard_bottom_margin: any) {
    var key = normalize_keyboard_bottom_margin(keyboard_bottom_margin);
    document.querySelector(':root').style.
        setProperty('--keyboard_bottom_margin', 
            key==='auto' ? 'env(safe-area-inset-bottom)':key);
    var btn = document.getElementById('button_keyboard_bottom_margin');
    if(btn)
    {
        btn.setAttribute('data-value', key);
        btn.textContent = keyboard_bottom_margin_label(key);
    }
}
$('#choose_keyboard_bottom_margin a').click(function () 
{
    var keyboard_bottom_margin=$(this).attr('data-value') || $(this).text();
    keyboard_bottom_margin = normalize_keyboard_bottom_margin(keyboard_bottom_margin);
    set_keyboard_bottom_margin(keyboard_bottom_margin);
    save_setting('keyboard_bottom_margin_',keyboard_bottom_margin);
    steamos_settings_focus();
});
//----
set_keyboard_sound_volume(load_setting('keyboard_sound_volume', '50'));
function set_keyboard_sound_volume(volumne: any) {
    keyboard_sound_volume = 0.01 * volumne;
    $("#button_keyboard_sound_volume").text(`${volumne}%`);
}
$('#choose_keyboard_sound_volume a').click(function () 
{
    var sound_volume=$(this).text();
    set_keyboard_sound_volume(sound_volume);
    save_setting('keyboard_sound_volume',sound_volume);
    steamos_settings_focus();
});
//----
set_keyboard_transparency(load_setting('keyboard_transparency', '0'));
function set_keyboard_transparency(value: any) {
    document.querySelector(':root').style.setProperty('--keyboard_opacity', `${100-value}%`);
    $("#button_keyboard_transparency").text(`${value}%`);
}
$('#choose_keyboard_transparency a').click(function () 
{
    let val=$(this).text();
    set_keyboard_transparency(val);
    save_setting('keyboard_transparency',val);
    steamos_settings_focus();
});
//---
key_haptic_feedback_switch = $('#key_haptic_feedback');
set_key_haptic_feedback = function(value: any){
    if ('vibrate' in navigator) {
        key_haptic_feedback = value;
        $('#key_haptic_feedback').prop('checked', value);
    } else {
        key_haptic_feedback=false;
        key_haptic_feedback_switch.prop('disabled', true);
    }
}

set_key_haptic_feedback(load_setting('key_haptic_feedback', true));
key_haptic_feedback_switch.change( function() {
    save_setting('key_haptic_feedback', this.checked);
    set_key_haptic_feedback(this.checked);
});

//----
    webgl_switch = $('#webgl_switch');
    var use_webgl=load_setting('use_webgl', false);
    webgl_switch.prop('checked', use_webgl);
    if(use_webgl)
    {
            wasm_create_renderer("webgl");
    }
    else
    {
            wasm_create_renderer("2d");
    }

    webgl_switch.change( function() {
        save_setting('use_webgl', this.checked);
    });
//----
    warp_switch = $('#warp_switch');
    var use_warp=load_setting('use_warp', false);
    warp_switch.prop('checked', use_warp);
    wasm_set_warp(use_warp ? 1:0);
    warp_switch.change( function() {
        wasm_set_warp(this.checked ? 1:0);
        save_setting('use_warp', this.checked);
    });

//----------

    pixel_art_switch = $('#pixel_art_switch');
    set_pixel_art = function(value: any){
        if(value)
        {
            $("#canvas").addClass("pixel_art");
        }
        else
        {
            $("#canvas").removeClass("pixel_art");
        }
        $('#pixel_art_switch').prop('checked', value);
    }    
    set_pixel_art(load_setting('pixel_art', true));
    pixel_art_switch.change( function() {
        pixel_art=this.checked;
        save_setting('pixel_art', this.checked);
        set_pixel_art(this.checked);
    });
//--------

borderless_switch = $('#borderless_switch');
var use_borderless=load_setting('borderless', false);
borderless_switch.prop('checked', use_borderless);
wasm_set_borderless(use_borderless);
borderless_switch.change( function() {
    wasm_set_borderless(this.checked);
    save_setting('borderless', this.checked);
    // SDL updates canvas.width/height in calculate_viewport — re-fit CSS aspect.
    setTimeout(scaleVMCanvas, 0);
});

//------


drive_power_save_switch = $('#OPT_DRV_POWER_SAVE');
var use_drive_power_save=load_setting('OPT_DRV_POWER_SAVE', true);
drive_power_save_switch.prop('checked', use_drive_power_save);
wasm_configure('OPT_DRV_POWER_SAVE',use_drive_power_save);
drive_power_save_switch.change( function() {
    wasm_configure('OPT_DRV_POWER_SAVE',this.checked);
    save_setting('OPT_DRV_POWER_SAVE', this.checked);
});



vic_power_save_switch = $('#OPT_VIC_POWER_SAVE');
var use_vic_power_save=load_setting('OPT_VIC_POWER_SAVE', true);
vic_power_save_switch.prop('checked', use_vic_power_save);
wasm_configure('OPT_VIC_POWER_SAVE',use_vic_power_save);
vic_power_save_switch.change( function() {
    wasm_configure('OPT_VIC_POWER_SAVE',this.checked);
    save_setting('OPT_VIC_POWER_SAVE', this.checked);
});

sid_power_save_switch = $('#OPT_SID_POWER_SAVE');
var use_sid_power_save=load_setting('OPT_SID_POWER_SAVE', true);
sid_power_save_switch.prop('checked', use_sid_power_save);
wasm_configure('OPT_SID_POWER_SAVE',use_sid_power_save);
sid_power_save_switch.change( function() {
    wasm_configure('OPT_SID_POWER_SAVE',this.checked);
    save_setting('OPT_SID_POWER_SAVE', this.checked);
});



//------

auto_snapshot_switch = $('#auto_snapshot_switch');
var take_auto_snapshots=load_setting('auto_snapshot_switch', false);
auto_snapshot_switch.prop('checked', take_auto_snapshots);
set_take_auto_snapshots(take_auto_snapshots ? 1:0);
auto_snapshot_switch.change( function() {
    set_take_auto_snapshots(this.checked ? 1:0);
    save_setting('auto_snapshot_switch', this.checked);
});

//------

wide_screen_switch = $('#wide_screen_switch');
use_wide_screen=load_setting('widescreen', false);
wide_screen_switch.prop('checked', use_wide_screen);
wide_screen_switch.change( function() {
    use_wide_screen  = this.checked;
    save_setting('widescreen', this.checked);
    scaleVMCanvas();
});
//------
  // create a reference for the wake lock
wakeLock = null;


check_wake_lock = async () => {
    if(is_running())
    {
        if(wakeLock != null)
        {
//            alert("req");
            requestWakeLock();
        }
    }
    else
    {
        if(wakeLock != null)
        {
//            alert("release");
            wakeLock.release();
        }
    }
}

// create an async function to request a wake lock
requestWakeLock = async () => {
    try {
      wakeLock = await navigator.wakeLock.request('screen');

      // change up our interface to reflect wake lock active
      $("#wake_lock_status").text("(Wake lock active — the app will stay awake; no auto-off.)");
      wake_lock_switch.prop('checked', true);

      // listen for our release event
      wakeLock.onrelease = function(ev: any) {
        console.log(ev);
      }
      wakeLock.addEventListener('release', () => {
        // if wake lock is released alter the button accordingly
        if(wakeLock==null)
            $("#wake_lock_status").text(`(No wake lock — the system will probably auto-off and sleep after a while.)`);
        else
            $("#wake_lock_status").text(`(Wake lock released while paused — the system will probably auto-off and sleep after a while.)`);
        wake_lock_switch.prop('checked', false);

      });
    } catch (err: any) {
      // if wake lock request fails - usually system related, such as battery
      $("#wake_lock_status").text(`(No wake lock — the system will probably auto-off and sleep after a while.) ${err.name}, ${err.message}`);
      wake_lock_switch.prop('checked', false);
      console.error(err);
//      alert(`error while requesting wakelock: ${err.name}, ${err.message}`);
    }
}

set_wake_lock = (use_wake_lock: any)=>{
    if (! ('wakeLock' in navigator)) {
        wake_lock_switch.prop('disabled', true);
        $("#wake_lock_status").text("(Wake lock is not supported in this browser — your system will decide when to turn the device off.)");
        return;
    }
    
    //already in the desired state
    if(use_wake_lock && wakeLock && !wakeLock.released)
        return;
    
    //release older wakelock 
    if(wakeLock && !wakeLock.released)
    {
        let current_wakelock=wakeLock;
        current_wakelock.release();
    }
    wakeLock = null;

    if(use_wake_lock)
    {
        requestWakeLock();
    }
}


wake_lock_switch = $('#wake_lock_switch');
use_wake_lock=load_setting('wake_lock', false);
wake_lock_switch.prop('checked', !!use_wake_lock);
if(use_wake_lock)
    set_wake_lock(true);
wake_lock_switch.change( function() {
    use_wake_lock  = this.checked;
    set_wake_lock(use_wake_lock);
    save_setting('wake_lock', use_wake_lock);
});
//---
add_click("button_fullscreen",()=>{
    if(!document.fullscreenEnabled) return;
    if(!document.fullscreenElement)
        document.documentElement.requestFullscreen({navigationUI: "hide"});
    else
        document.exitFullscreen();
});
//------

$('.layer').change( function(event: any) {
    //recompute stencil cut out layer value
    const layers={
        sprite0: 0x01,
        sprite1: 0x02,
        sprite2: 0x04,
        sprite3: 0x08,
        sprite4: 0x10,
        sprite5: 0x20,
        sprite6: 0x40,
        sprite7: 0x80,        
    };
    const GLOBAL_SPRITE_BIT= 0x1100;

    var layer_value = 0;
    for(var layer_id in layers)
    {
        if(document.getElementById(layer_id).checked)
        {
            layer_value |= layers[layer_id];
        }
    }
    if((layer_value & 0xff) != 0)
    {
        layer_value |= GLOBAL_SPRITE_BIT;
    }

    wasm_cut_layers( layer_value );
});

    function after_reset_action() {
        reset_keyboard();
        // Close the menu panel and leave the emulator running (not paused behind a closed panel).
        $('#navbar').collapse('hide');
        if(!is_running())
        {
            app.button_run_click();
        }
    }
    add_click('button_soft_reset', function() {
        Module._wasm_soft_reset();
        after_reset_action();
    });
    add_click('button_hard_reset', function() {
        Module._wasm_hard_reset();
        after_reset_action();
    });
//---
    running=true;
    emulator_currently_runs=false;
    // Panel pause control removed; keep programmatic pause/run for action scripts / loaders.
    window.app = window.app || {};
    app.button_run_click = function() {
        hide_all_tooltips();
        if(running)
        {
            wasm_halt();
            running = false;
        }
        else
        {
            //have to catch an intentional "unwind" exception here, which is thrown
            //by emscripten_set_main_loop() after emscripten_cancel_main_loop();
            //to simulate infinity gamelloop see emscripten API for more info ...
            try{wasm_run();} catch (e: any) {}
            running = true;
        }
        check_wake_lock();
    };

    sync_max_speed_switch = function() {
        try {
            let mode = wasm_get_config("OPT_C64_WARP_MODE");
            $('#max_speed_switch').prop('checked', mode === 2 /* WARP_ALWAYS */);
        } catch (e: any) {}
    };
    sync_max_speed_switch();
    $('#max_speed_switch').change(function () {
        let mode = wasm_get_config("OPT_C64_WARP_MODE");
        let is_always = mode === 2;
        if (this.checked !== is_always) {
            action('toggle_warp');
        }
        sync_max_speed_switch();
        hide_all_tooltips();
    });

    $('#modal_file_slot').on('hidden.bs.modal', function () {
        $("#filedialog").val(''); //clear file slot after file has been loaded
    });

    $( "#modal_file_slot" ).keydown((event: any) => {
            if(event.key === "Enter" && $("#button_insert_file").attr("disabled")!=true)
            {
                //insert_file();
                prompt_for_drive();
                // $( "#button_insert_file" ).click();                        
            }
            return false;
        }
    );

    reset_before_load=false;
    insert_file = function(drive: any=0) 
    {   
        selected_drive=drive;
        last_selected_drive=drive;
        if($('#div_zip_content').is(':visible'))
        {
            configure_file_dialog(reset_before_load);
            return;
        }

        if(force_run_file_autos)
        {
            apply_run_file_auto_flags();
        }
        
        do_auto_load = $("#auto_load").prop('checked')
        do_auto_run =  $("#auto_run").prop('checked');
        do_auto_press_play= $("#auto_press_play").prop('checked');
        reset_before_load = $("#auto_reset").prop('checked');
        force_run_file_autos = false;

        const continue_insert_file = function() {
        $('#modal_file_slot').modal('hide');

        var execute_load = async function(drive: any){
            // Claim before waiting so an in-flight boot remount skips this slot.
            var claim_slot = device_slot_for_media(drive, file_slot_file_name);
            if(claim_slot) claim_device_mount_slot(claim_slot);
            await wait_for_device_mount_restore_idle();

            var filetype = wasm_loadfile(file_slot_file_name, file_slot_file, file_slot_file.byteLength, drive);

            // Update current_side based on the mounted file
            current_side = get_side_number(file_slot_file_name);

            if(file_slot_file_name)
            {
                const loaded_name = String(file_slot_file_name);
                if(drive >= 8 && loaded_name.match(/[.](d64|g64)$/i))
                {
                    drive_disk_names[drive] = loaded_name;
                    drive_disk_bytes[drive] = file_slot_file ? file_slot_file.slice(0) : null;
                    remember_device_mount('disk' + drive);
                    try { refresh_disk_drive_rows(); } catch (e: any) {}
                }
                else if(loaded_name.match(/[.](tap|t64)$/i))
                {
                    tape_device_name = loaded_name;
                    tape_device_bytes = file_slot_file ? file_slot_file.slice(0) : null;
                    remember_device_mount('tape');
                    try { refresh_disk_drive_rows(); } catch (e: any) {}
                }
                else if(loaded_name.match(/[.]crt$/i))
                {
                    cart_device_name = loaded_name;
                    cart_device_bytes = file_slot_file ? file_slot_file.slice(0) : null;
                    remember_device_mount('cart');
                    try { refresh_disk_drive_rows(); } catch (e: any) {}
                }
            }

            if(auto_selecting_app_title)
            {
                //if it is a disk from a multi disk zip file, apptitle should be the name of the zip file only
                //instead of disk1, disk2, etc....
                if(last_zip_archive_name !== null)
                {
                    global_apptitle = last_zip_archive_name;
                }
                else
                {
                    global_apptitle = file_slot_file_name;
                }

                get_custom_buttons(global_apptitle, 
                    function(the_buttons: any) {
                        custom_keys = the_buttons;
                        for(let param_button of call_param_buttons)
                        {
                            custom_keys.push(param_button);
                        }
                        install_custom_keys();
                    }
                );
            }
            if(call_param_dialog_on_disk == false)
            {//loading is probably done by scripting
            }
            else if(file_skips_disk_load(file_slot_file_name))
            {
                // Already injected/mounted by wasm_loadfile — skip disk LOAD"*".
                // .vc64 restores via button_run_click below; others just RUN.
                if(do_auto_run && !String(file_slot_file_name).match(/[.]vc64$/i))
                {
                    wasm_auto_type("\nrun:\n");
                }
            }
            else if(do_auto_load)
            {
                if(file_slot_file_name.endsWith('.tap'))
                {
                    //shift + runStop
                    wasm_auto_type("\nload\n");
                    //action("'Enter=>30ms=>shiftrunstop'");
                    //emit_string(['Enter','ShiftRunStop']);
                    
                    if(do_auto_press_play)
                    {
                        //press play on tape shortly after emitting load command
                        setTimeout(function() {wasm_press_play(); },650);
                    }
/*                  https://github.com/vc64web/virtualc64web/issues/79  
                    if(do_auto_run)
                    {
                        fire_when_no_more_message("MSG_VC1530_PROGRESS",function() {
                            emit_string(['Enter','r','u','n','Enter']);
                        });
                    }
*/
                }
                else
                {                    
                    wasm_auto_type(`load"*",${last_selected_drive==0?8:last_selected_drive},1:\n`);
                    if(do_auto_run)
                    {
                        await disk_loading_finished();
                        wasm_auto_type("\nrun:\n");    
                    }
                }
            }
            else if(do_auto_run)
            {
                wasm_auto_type("\nrun:\n");
            }
            if(file_slot_file_name.endsWith('.vc64'))
            {
                app.button_run_click();
                if(!is_running())
                {
                    app.button_run_click();
                }    
            }
            try {
                if(typeof remember_active_running_medium === 'function'
                    && (do_auto_run || String(file_slot_file_name || '').match(/[.](prg|t64|crt|vc64)$/i)))
                {
                    remember_active_running_medium(global_apptitle || file_slot_file_name);
                }
            } catch (e: any) { console.error(e); }
        };

        if(!is_running())
        {
            app.button_run_click();
        }
        let kernal_rom=JSON.parse(wasm_rom_info()).kernal;
        var faster_open_roms_installed = kernal_rom.startsWith("M.E.G.A") || kernal_rom.startsWith("Patched");
        
        //the roms differ from cold-start to ready prompt, orig-roms 3300ms and open-roms 250ms   
        var time_since_start=wasm_get_cpu_cycles();
        var time_coldstart_to_ready_prompt = faster_open_roms_installed ? 500000:2700000;
 
        if(reset_before_load == false)
        {
            if(time_since_start>time_coldstart_to_ready_prompt)
            {
//                console.log("direct cycles now ="+time_since_start+ " time_coldstart_to_ready_prompt"+time_coldstart_to_ready_prompt);
                execute_load(drive);
            }
            else
            {
//                 console.log("not direct cycles now ="+time_since_start+ " time_coldstart_to_ready_prompt"+time_coldstart_to_ready_prompt);

                var intervall_id = setInterval(() => {  
                    var cycles_now= wasm_get_cpu_cycles();
//                    console.log("cycles now ="+cycles_now+ " time_coldstart_to_ready_prompt"+time_coldstart_to_ready_prompt);

                    if(cycles_now > time_coldstart_to_ready_prompt)
                    {
                        clearInterval(intervall_id);
                        execute_load(drive);
                    }
                }, 50);
            }
        }
        else
        {
            //$('#alert_reset').show();
            wasm_reset();
            reset_keyboard();

            var intervall_id = setInterval(() => {  
                var cycles_now= wasm_get_cpu_cycles();
//                console.log("cycles now ="+cycles_now+ " time_coldstart_to_ready_prompt"+time_coldstart_to_ready_prompt+ "  id="+intervall_id);
                if(cycles_now > time_coldstart_to_ready_prompt)
                {
                    clearInterval(intervall_id);
                    execute_load(drive);
            //        $('#alert_reset').hide();
                    reset_before_load=false;
                }
            }, 50);
        }
        selected_drive=0;//reset selected drive after load
        };

        if(typeof archive_running_medium_before_run === 'function')
        {
            void archive_running_medium_before_run().then(continue_insert_file, continue_insert_file);
            return;
        }
        continue_insert_file();
    }
    
    document.querySelector("#button_insert_file").addEventListener("click",
        (event: any)=>{event.stopPropagation(); prompt_for_drive();}
    )
    //$("#button_insert_file").click(insert_file);
    
    $('#modal_take_snapshot').on('hidden.bs.modal', function () {
        if(is_running())
        {
            setTimeout(function(){try{wasm_run();} catch (e: any) {}},200);
        }
    }).keydown((event: any) => {
            if(event.key === "Enter")
            {
                $( "#button_save_snapshot" ).click();                        
            }
            return true;
        }
    );
   
    add_click('button_take_snapshot',function() 
    {       
        // Save immediately with the default name the dialog used to prefill.
        wasm_halt();
        let app_name = global_apptitle;
        var snapshot_json= wasm_take_user_snapshot();
        var snap_obj = JSON.parse(snapshot_json);
        var snapshot_buffer = new Uint8Array(Module.HEAPU8.buffer, snap_obj.address, snap_obj.size);
        save_snapshot(app_name, snapshot_buffer.slice(0,snap_obj.size));

        if(is_running())
        {
            setTimeout(function(){try{wasm_run();} catch (e: any) {}},200);
        }
        if(document.querySelector('#sd-section-state.active'))
        {
            try { load_browser('snapshots'); } catch (e: any) { console.error(e); }
        }
    });

    $('#button_export_disk9_snapshot').click(()=>export_disk_in_drive(9));

    $('#button_save_snapshot').click(function() 
    {       
        let app_name = $("#input_app_title").val();
        var snapshot_json= wasm_take_user_snapshot();
        var snap_obj = JSON.parse(snapshot_json);
        var snapshot_buffer = new Uint8Array(Module.HEAPU8.buffer, snap_obj.address, snap_obj.size);
   
        //snapshot_buffer is only a typed array view therefore slice, which creates a new array with byteposition 0 ...
        save_snapshot(app_name, snapshot_buffer.slice(0,snap_obj.size));
   
        $("#modal_take_snapshot").modal('hide');
        if(document.querySelector('#sd-section-state.active'))
        {
            try { load_browser('snapshots'); } catch (e: any) { console.error(e); }
        }
    });

    $('#modal_settings').on('show.bs.modal', function() 
    {    
        let traits = JSON.parse(wasm_rom_info());
        if(traits.crt.startsWith("REU"))
        {
            let mem=traits.crt.replace("REU","")/1024;
            mem = mem<1024 ? `${mem} KB`:`${mem/1024} MB` ;
            sync_expansion_ram_button("REU "+mem);
        }
        else if(traits.crt.startsWith("GeoRam"))
        {
          let mem=traits.crt.replace("GeoRam","")/1024;
          mem = mem<1024 ? `${mem} KB`:`${mem/1024} MB` ;
          sync_expansion_ram_button("GeoRAM "+mem);
        }
        else
        {
            sync_expansion_ram_button("none");
        }
        
    });
    //--
    const speed_percentage_text =`Execute the number of frames per host refresh needed to match <span>{0}</span> of the original C64's speed.

The PAL C64 refreshes at 50.125&nbsp;Hz, which does not match the refresh rates of most modern monitors. Similarly, the NTSC C64 runs at 59.826&nbsp;Hz, which is also slightly off today's standard.
<br>
This discrepancy can lead to stuttering or jumpy movement, depending on the content being displayed.<br><br>For smoother video output, consider enabling the <span>Vsync</span> option. Vsync synchronises the emulation with your display's refresh rate, giving smoother visuals by adjusting the C64's emulation speed to match the monitor.
    `;
    const vsync_text=" Video output is smoother when using <span>Vsync</span>. However, depending on your monitor's refresh rate, the resulting speed may not be exactly 100% of the original C64's speed.";
    speed_text={
        "every 2nd vsync": "Render one C64 frame on every second vsync."+vsync_text,
        "vsync":"Render exactly one C64 frame on vsync."+vsync_text,
        "2 frames on vsync":"Render two C64 frames on vsync."+vsync_text,
        "50%":`<span>slow motion</span> ${speed_percentage_text.replace("{0}","50%")}`,
        "75%":`<span>slow motion</span> ${speed_percentage_text.replace("{0}","75%")}`,
        "100%":`<span>original speed</span> ${speed_percentage_text.replace("{0}","100%")}`,
        "120%":`<span>fast</span> ${speed_percentage_text.replace("{0}","120%")}`,
        "160%":`<span>fast</span> ${speed_percentage_text.replace("{0}","160%")}`,
        "200%":`<span>very fast</span> ${speed_percentage_text.replace("{0}","200%")}`
    }

    // Stored keys stay lowercase; UI shows title-case labels for vsync options.
    function frame_sync_key(value: any): string {
        var raw = String(value == null ? '' : value).trim();
        var lower = raw.toLowerCase();
        if(lower === 'every 2nd vsync') return 'every 2nd vsync';
        if(lower === 'vsync') return 'vsync';
        if(lower === '2 frames on vsync') return '2 frames on vsync';
        return raw;
    }
    function frame_sync_label(value: any): string {
        var key = frame_sync_key(value);
        var menu = document.getElementById('choose_speed');
        if(menu)
        {
            var items = menu.querySelectorAll('a.dropdown-item');
            for(var i = 0; i < items.length; i++)
            {
                if((items[i] as HTMLElement).getAttribute('data-value') === key)
                    return (items[i].textContent || key).trim() || key;
            }
        }
        if(key === 'every 2nd vsync') return 'Every 2nd vsync';
        if(key === 'vsync') return 'Vsync';
        return key;
    }
    function sync_speed_button(value: any) {
        var key = frame_sync_key(value);
        var btn = document.getElementById('button_speed');
        if(btn)
        {
            btn.setAttribute('data-value', key);
            btn.textContent = frame_sync_label(key);
        }
    }

    current_speed=100;
    set_speed = function (new_speed: any) {
        var key = frame_sync_key(new_speed);
        sync_speed_button(key);
        $('#speed_text').html(speed_text[key]);

        selected_speed = key.replaceAll("%","").replaceAll(" ","");
        if(selected_speed.includes("vsync"))
        {
            let map = {"every2ndvsync":-2,"vsync":1,"2framesonvsync":2};
            selected_speed=map[selected_speed];
        }

        current_speed=selected_speed;
        wasm_configure("OPT_C64_SPEED_BOOST", current_speed);

        save_setting('frame_sync', key);
    }
    $('#choose_speed a').click(function () 
    {
        selected_speed=$(this).attr('data-value') || $(this).text();
        set_speed(selected_speed);
        steamos_settings_focus();
    });
    set_speed(load_setting("frame_sync","100%"));
//--
function run_ahead_frames(value: any): number {
    var raw = String(value == null ? '' : value).trim().toLowerCase();
    var n = parseInt(raw.replace(/[^\d]/g, ''), 10);
    if(!(n >= 0 && n <= 6))
        n = 0;
    return n;
}
function run_ahead_label(value: any): string {
    var n = run_ahead_frames(value);
    if(n === 0) return '0 frame';
    if(n === 1) return '1 frame';
    return n + ' frames';
}
set_run_ahead = function (run_ahead: any) {
    var frames = run_ahead_frames(run_ahead);
    var label = run_ahead_label(frames);
    $("#button_run_ahead").text(label);
    wasm_configure("OPT_EMU_RUN_AHEAD", frames);
}
set_run_ahead(load_setting('run_ahead', '0 frame'));
$('#choose_run_ahead a').click(function () 
{
    var run_ahead=$(this).text();
    set_run_ahead(run_ahead);
    save_setting('run_ahead', run_ahead_label(run_ahead));
    steamos_settings_focus();
});
//--- REU
function expansion_ram_key(value: any): string {
    var raw = String(value == null ? '' : value).trim();
    // Stored keys stay lowercase for none; tolerate capitalised display text if saved.
    if(raw.toLowerCase() === 'none') return 'none';
    return raw;
}
function expansion_ram_label(value: any): string {
    var key = expansion_ram_key(value);
    var menu = document.getElementById('choose_expansion_ram');
    if(menu)
    {
        var items = menu.querySelectorAll('a.dropdown-item');
        for(var i = 0; i < items.length; i++)
        {
            if((items[i] as HTMLElement).getAttribute('data-value') === key)
                return (items[i].textContent || key).trim() || key;
        }
    }
    if(key === 'none') return 'None';
    return key;
}
function sync_expansion_ram_button(value: any) {
    var key = expansion_ram_key(value);
    var btn = document.getElementById('button_expansion_ram');
    if(btn)
    {
        btn.setAttribute('data-value', key);
        btn.textContent = expansion_ram_label(key);
    }
}
set_expansion_ram = function (expansion: any) {
    var key = expansion_ram_key(expansion);
    sync_expansion_ram_button(key);
    let isREU = key.includes("REU");

    let value = key.replace("REU","").replace("GeoRAM","").replace("KB","").trim();
    if(value.includes("MB"))
    {
        value = value.replace("MB","").trim();
        value = value*1024;
    }
    wasm_configure(isREU ? "REU": "GeoRAM",value);
    
}
set_expansion_ram(load_setting('expansion_ram', 'none'));

$('#choose_expansion_ram a').click(function () 
{
    var expansion_ram=$(this).attr('data-value') || $(this).text();
    set_expansion_ram(expansion_ram);
    save_setting('expansion_ram', expansion_ram_key(expansion_ram));
    steamos_settings_focus();
});

//---
set_vic_rev = function (vic_rev: any) {
    $("#button_vic_rev").text(vic_rev);
    wasm_configure(vic_rev);
    PAL_VIC=vic_rev.includes("PAL");;
    // Viewport crop updates via MSG_PAL/NTSC → calculate_viewport; re-fit after.
    setTimeout(scaleVMCanvas, 0);
}
set_vic_rev(load_setting('vic_rev', 'PAL 50Hz 6569 R3'));

$('#choose_vic_rev a').click(function () 
{
    var vic_rev=$(this).text();
    set_vic_rev(vic_rev);
    save_setting('vic_rev',vic_rev)
    steamos_settings_focus();
});

    set_sid_model = function (sid_model: any) {
        $("#button_sid_model").text(sid_model);
        wasm_set_sid_model(parseInt(sid_model));
    }
    set_sid_model(load_setting('sid_model', '8580'));

    $('#choose_sid_model a').click(function () 
    {
        var sid_model=$(this).text();
        set_sid_model(sid_model);
        save_setting('sid_model',sid_model)
        steamos_settings_focus();
    });

    function normalize_2nd_sid(value: any): string {
        var key = String(value == null ? '' : value).trim();
        var lower = key.toLowerCase();
        if(lower === 'disabled') return 'disabled';
        // URL/action keys and capitalised display text → stored key.
        var m = lower.match(/^enabled at \$(d420|d440|d460|d500)$/);
        if(m) return 'enabled at $' + m[1];
        return key;
    }
    function second_sid_label(value: any): string {
        var key = normalize_2nd_sid(value);
        var menu = document.getElementById('choose_2nd_sid_addr');
        if(menu)
        {
            var items = menu.querySelectorAll('a.dropdown-item');
            for(var i = 0; i < items.length; i++)
            {
                if((items[i] as HTMLElement).getAttribute('data-value') === key)
                    return (items[i].textContent || key).trim() || key;
            }
        }
        if(key === 'disabled') return 'Disabled';
        if(key.indexOf('enabled at $') === 0)
            return 'Enabled at $' + key.slice('enabled at $'.length);
        return key;
    }
    set_2nd_sid = function (sid_addr: any) {
        sid_addr = normalize_2nd_sid(sid_addr);
        var btn = document.getElementById('button_2nd_sid');
        if(btn)
        {
            btn.setAttribute('data-value', sid_addr);
            btn.textContent = second_sid_label(sid_addr);
        }
        if(sid_addr == "disabled")
        {
            wasm_set_2nd_sid(0);
        }
        else
        {
            wasm_set_2nd_sid(parseInt(sid_addr.replace("enabled at $",""),16));
        }
    }
    set_2nd_sid(load_setting('second_sid', 'disabled'));
    $('#choose_2nd_sid_addr a').click(function () 
    {
        var sid_addr=$(this).attr('data-value') || $(this).text();
        set_2nd_sid(sid_addr);
        save_setting('second_sid', normalize_2nd_sid(sid_addr));
        steamos_settings_focus();
    });


    function sid_engine_key(value: any): string {
        var raw = String(value == null ? '' : value).trim().toLowerCase();
        raw = raw.replace(/\s*-\s*/g, ' ').replace(/\s+/g, ' ');
        if(raw.indexOf('resample') >= 0) return 'ReSID resample';
        if(raw.indexOf('interpolate') >= 0) return 'ReSID interpolate';
        return 'ReSID fast';
    }
    set_sid_engine = function (sid_engine: any) {
        var key = sid_engine_key(sid_engine);
        $("#button_sid_engine").text(key);
        wasm_set_sid_engine(key);
    }
    set_sid_engine(load_setting('sid_engine', 'ReSID fast'));
    $('#choose_sid_engine a').click(function () 
    {
        var sid_engine=$(this).text();
        set_sid_engine(sid_engine);
        save_setting('sid_engine', sid_engine_key(sid_engine));
        steamos_settings_focus();
    });



    // WASM expects US key "color"; UI shows UK "Colour". Stored keys stay lowercase.
    function palette_wasm_key(value: any): string {
        var key = String(value == null ? '' : value).replace('_', ' ').trim();
        var lower = key.toLowerCase();
        if(lower === 'colour' || lower === 'color') return 'color';
        if(lower === 'black white') return 'black white';
        if(lower === 'paper white') return 'paper white';
        if(lower === 'green') return 'green';
        if(lower === 'amber') return 'amber';
        if(lower === 'sepia') return 'sepia';
        return key;
    }
    function palette_display_label(value: any): string {
        var key = palette_wasm_key(value);
        var menu = document.getElementById('choose_color_palette');
        if(menu)
        {
            var items = menu.querySelectorAll('a.dropdown-item');
            for(var i = 0; i < items.length; i++)
            {
                if((items[i] as HTMLElement).getAttribute('data-value') === key)
                    return (items[i].textContent || key).trim() || key;
            }
        }
        if(key === 'color') return 'Colour';
        if(key === 'black white') return 'Black white';
        if(key === 'paper white') return 'Paper white';
        if(key === 'green') return 'Green';
        if(key === 'amber') return 'Amber';
        if(key === 'sepia') return 'Sepia';
        return key;
    }
    set_color_palette(load_setting('color_palette', 'color'));
    function set_color_palette(color_palette: any) {
        var wasm_key = palette_wasm_key(color_palette);
        var btn = document.getElementById('button_color_palette');
        if(btn)
        {
            btn.setAttribute('data-value', wasm_key);
            btn.textContent = palette_display_label(wasm_key);
        }
        wasm_set_color_palette(wasm_key);
    }
    $('#choose_color_palette a').click(function () 
    {
        var color_palette=$(this).attr('data-value') || $(this).text();
        var wasm_key = palette_wasm_key(color_palette);
        set_color_palette(wasm_key);
        save_setting('color_palette', wasm_key);
        steamos_settings_focus();
    });

    setup_browser_interface();

    function apply_port1_choice(value: any, opts: any = null) {
        var requestLock = !opts || opts.requestLock !== false;
        var shouldPersist = !opts || opts.persist !== false;
        port1 = value;
        sync_port_dropdown(1, port1);
        if(port1 == port2 ||
           (is_keyboard_joystick_port(port1) && is_keyboard_joystick_port(port2)))
        {
            port2 = 'none';
            sync_port_dropdown(2, port2);
        }

        if(v_joystick == null && port1 == 'touch')
        {
            register_v_joystick();
            install_custom_keys();
        }
        if(port1 != 'touch' && port2 != 'touch')
        {
            unregister_v_joystick();
        }
        if(port1 == 'mouse')
        {                
            mouse_port=1;    
            canvas.addEventListener('click', request_pointerlock);
            if(requestLock) request_pointerlock();
        }
        else if(port2 != 'mouse')
        {
            canvas.removeEventListener('click', request_pointerlock);
            remove_pointer_lock_fallback();
        }
        if(typeof port1 === 'string' && port1.startsWith('mouse touch'))
        {
            mouse_touchpad_pattern=port1;
            mouse_touchpad_port=1;
            document.addEventListener('touchstart',emulate_mouse_touchpad_start, false);
            document.addEventListener('touchmove',emulate_mouse_touchpad_move, false);
            document.addEventListener('touchend',emulate_mouse_touchpad_end, false);
        }
        else if(!(typeof port2 === 'string' && port2.startsWith('mouse touch')))
        {
            document.removeEventListener('touchstart',emulate_mouse_touchpad_start, false);
            document.removeEventListener('touchmove',emulate_mouse_touchpad_move, false);
            document.removeEventListener('touchend',emulate_mouse_touchpad_end, false);
        }
        if(shouldPersist) persist_port_settings();
    }

    function apply_port2_choice(value: any, opts: any = null) {
        var requestLock = !opts || opts.requestLock !== false;
        var shouldPersist = !opts || opts.persist !== false;
        port2 = value;
        sync_port_dropdown(2, port2);
        if(port1 == port2 || 
           (typeof port1 === 'string' && typeof port2 === 'string' &&
            port1.indexOf("touch")>=0 && port2.indexOf("touch")>=0) ||
           (is_keyboard_joystick_port(port1) && is_keyboard_joystick_port(port2)))
        {
            port1 = 'none';
            sync_port_dropdown(1, port1);
        }

        if(v_joystick == null && port2 == 'touch')
        {
            register_v_joystick();
            install_custom_keys();
        }
        if(port1 != 'touch' && port2 != 'touch')
        {
            unregister_v_joystick();
        }
        if(port2 == 'mouse')
        {                
            mouse_port=2;
            canvas.addEventListener('click', request_pointerlock);
            if(requestLock) request_pointerlock();
        }
        else if(port1 != 'mouse')
        {
            canvas.removeEventListener('click', request_pointerlock);
            remove_pointer_lock_fallback();
        }
        if(typeof port2 === 'string' && port2.startsWith('mouse touch'))
        {
            mouse_touchpad_pattern=port2;
            mouse_touchpad_port=2;
            document.addEventListener('touchstart',emulate_mouse_touchpad_start, false);
            document.addEventListener('touchmove',emulate_mouse_touchpad_move, false);
            document.addEventListener('touchend',emulate_mouse_touchpad_end, false);
        }
        else if(!(typeof port1 === 'string' && port1.startsWith('mouse touch')))
        {
            document.removeEventListener('touchstart',emulate_mouse_touchpad_start, false);
            document.removeEventListener('touchmove',emulate_mouse_touchpad_move, false);
            document.removeEventListener('touchend',emulate_mouse_touchpad_end, false);
        }
        if(shouldPersist) persist_port_settings();
    }

    $('#choose_port1').on('click', 'a.dropdown-item:not(.sd-dropdown-cancel)', function (e: any) {
        e.preventDefault();
        var chosen = $(this).attr('data-value');
        if(!port_mode_available(chosen)) return;
        note_manual_port_choice(1, chosen);
        apply_port1_choice(chosen);
        steamos_settings_focus();
    });
    $('#choose_port2').on('click', 'a.dropdown-item:not(.sd-dropdown-cancel)', function (e: any) {
        e.preventDefault();
        var chosen = $(this).attr('data-value');
        if(!port_mode_available(chosen)) return;
        note_manual_port_choice(2, chosen);
        apply_port2_choice(chosen);
        steamos_settings_focus();
    });
    // Capability filter first so unavailable persisted modes fall back before wiring.
    apply_port_capability_filter();
    // Wire side effects for persisted (or URL-overridden) port selections; no pointer-lock popup on load.
    apply_port1_choice_ref = apply_port1_choice;
    apply_port2_choice_ref = apply_port2_choice;
    apply_port1_choice(port1, { requestLock: false, persist: false });
    apply_port2_choice(port2, { requestLock: false, persist: false });
    persist_port_settings();
    // Used by sync_ui_after_state_load after MSG_SNAPSHOT_RESTORED.
    reapply_port_choices = function() {
        apply_port_capability_filter();
        apply_port1_choice(port1, { requestLock: false, persist: false });
        apply_port2_choice(port2, { requestLock: false, persist: false });
    };
    try { try_restore_gamepad_ports(); } catch (e: any) {}
    try { bind_sd_dropdown_menus(); } catch (_bindLate: any) {}

    // Touch layout swap updates Controllers help text; Port labels stay fixed.
    touch_swap_move_button_switch = document.getElementById('touch_swap_move_button');
    if(touch_swap_move_button_switch) {
        const updateTouchLayoutOptions = () => {
            const j_option1 = document.getElementById('touch_joystick1');
            const j_option2 = document.getElementById('touch_joystick2');
            const m_option1 = document.getElementById('touch_mouse1');
            const m_option2 = document.getElementById('touch_mouse2');
            
            left_handed = touch_swap_move_button_switch.checked;

            if(j_option1) j_option1.textContent = PORT_MODE_LABELS.touch;
            if(j_option2) j_option2.textContent = PORT_MODE_LABELS.touch;
            if(m_option1) m_option1.textContent = PORT_MODE_LABELS['mouse touchpad'];
            if(m_option2) m_option2.textContent = PORT_MODE_LABELS['mouse touchpad'];
            if(port1 == 'touch' || (typeof port1 === 'string' && port1.startsWith('mouse touch')))
                sync_port_dropdown(1, port1);
            if(port2 == 'touch' || (typeof port2 === 'string' && port2.startsWith('mouse touch')))
                sync_port_dropdown(2, port2);
            save_setting('touch_swap_move_button', touch_swap_move_button_switch.checked);


            document.getElementById('touch_swap_move_button_false').style.display=left_handed?"none":"inherit";
            document.getElementById('touch_swap_move_button_true').style.display=left_handed?"inherit":"none";

            if(v_joystick != null)
            {
                unregister_v_joystick()
                register_v_joystick();
            }
        };
        
        left_handed = load_setting('touch_swap_move_button', false);
        touch_swap_move_button_switch.checked = left_handed;
        updateTouchLayoutOptions();
        
        touch_swap_move_button_switch.addEventListener('change', updateTouchLayoutOptions);
    }

    var upload_form = document.getElementById('theFileInput');
    if(upload_form)
    {
        upload_form.addEventListener("submit", function(e: any) {
            e.preventDefault();
            handleFileInput();
        }, false);
    }

    // File…: park/place the shared Insert input as an opacity overlay on Media.
    // Change → pushFile is bound once in bind_device_more_menus (same FileList path).
    (function bind_run_file_control() {
        var button = document.getElementById('button_run_file');
        var wrap = document.getElementById('run_file_wrap');
        window.app = window.app || {};
        (window.app as any).button_run_file_click = function() {
            open_run_file_picker();
        };
        try {
            place_device_insert_input(
                (typeof steamos_active_section !== 'undefined' && steamos_active_section === 'media')
                    ? 'run_file' : 'devices'
            );
        } catch (_e: any) {
            place_device_insert_input('devices');
        }
        if(wrap && !(wrap as any)._run_file_intent_bound)
        {
            (wrap as any)._run_file_intent_bound = true;
            // Mark run intent before the native file tap completes.
            wrap.addEventListener('pointerdown', function() {
                file_pick_intent = 'run';
                device_insert_target = null;
                if(button && !button.classList.contains('pop'))
                    button.classList.add('pop');
            }, true);
            wrap.addEventListener('click', function(ev: any) {
                var input = document.getElementById('device_insert_filedialog');
                if(ev.target === input) return;
                // Overlay missing / not placed — surface and fall back.
                show_file_picker_diag('File…: tap missed shared file input');
                open_run_file_picker();
            }, true);
        }
        if(button)
        {
            button.addEventListener('animationend', function() {
                button.classList.remove('pop');
            });
        }
    })();
    var upload_filedialog = document.getElementById('filedialog') as HTMLInputElement | null;
    if(upload_filedialog)
    {
        upload_filedialog.addEventListener("change", function(e: any) {
              file_pick_intent = 'upload';
              handleFileInput();
              this.value=null; //to be able to load the same file again on change
        }, false);
    }

    $("html").on('dragover', function(e: any) {dragover_handler(e.originalEvent); return false;}) 
    .on('drop', function (e: any) {
        drop_handler( e.originalEvent );
        return false;
    });



//---- firmware panel ROM pickers
   document.getElementById('button_fetch_open_roms').addEventListener("click", function(e: any) {
       fetchOpenROMS();
   }, false);

   var bindFirmwareRomPicker = function (button_id: any, input_id: any, forced_rom_name: any) {
        var button = document.getElementById(button_id);
        var input = document.getElementById(input_id) as HTMLInputElement;
        if(!button || !input) return;

        button.addEventListener("click", function() {
            // Accept is set in HTML (incl. octet-stream for iOS). Mutating accept
            // immediately before click() can make Safari refuse the picker.
            input.click();
        }, false);

        input.addEventListener("change", async function() {
            var file = input.files && input.files[0];
            input.value = "";
            if(!file) return;
            try {
                var arrayBuffer = await file.arrayBuffer();
                var byteArray = new Uint8Array(arrayBuffer);
                var ok = await installRomBytes(forced_rom_name || file.name, byteArray, {
                    source: "file",
                    fileName: file.name
                });
                if(ok)
                {
                    load_roms(false);
                    try { refresh_firmware_panel_status(); } catch (e) {}
                    if(typeof required_roms_loaded !== 'undefined' && required_roms_loaded)
                    {
                        try { wasm_reset(); reset_keyboard(); } catch (e) {}
                    }
                }
                else
                {
                    console.log("could not install rom from file", file.name);
                }
            } catch (e) {
                console.log("could not read rom file", e);
            }
        }, false);
   };

   bindFirmwareRomPicker('button_firmware_kernal', 'firmware_kernal_file', 'kernal.rom');
   bindFirmwareRomPicker('button_firmware_basic', 'firmware_basic_file', 'basic.rom');
   bindFirmwareRomPicker('button_firmware_chargen', 'firmware_chargen_file', 'charset.rom');
   bindFirmwareRomPicker('button_firmware_1541', 'firmware_1541_file', '1541.rom');
   try { refresh_firmware_panel_status(); } catch (e) {}

//---- firmware panel ROM pickers end

    document.addEventListener('keyup', keyup, false);
    document.addEventListener('keydown', keydown, false);

    window.addEventListener("gamepadconnected", function(e: any) {
        var gp = e.gamepad;
        console.log("Gamepad connected at index %d: %s. %d buttons, %d axes.",
            gp.index, gp.id,
            gp.buttons.length, gp.axes.length);
        try { gamepad_sdl_note_present(gp); } catch (err: any) {}
        sync_gamepad_port_menus();
        try { try_restore_gamepad_ports(); } catch (err: any) {}
    });
    window.addEventListener("gamepaddisconnected", function(event: any) {
        console.log("A gamepad disconnected:");
        console.log(event.gamepad);
        forget_gamepad_axis_live(event.gamepad);
        try {
            var idx = event.gamepad && event.gamepad.index;
            if(String(port1) === String(idx)) delete last_gamepad_cmd['1'];
            if(String(port2) === String(idx)) delete last_gamepad_cmd['2'];
            var live_key = event.gamepad ? gamepad_live_key(event.gamepad) : '';
            if(live_key) delete gamepad_menu_prev[live_key];
        } catch (e: any) {}
        // Port clears to None here but manual identity map is kept for restore.
        sync_gamepad_port_menus();
    });
    // Chrome only exposes pads after a button press; rescan when Controllers opens.
    sync_gamepad_port_menus();

    scaleVMCanvas();


    var bEnableCustomKeys = true;
    if(!bEnableCustomKeys)
    {
        $("#button_custom_key").remove();
    }
    if(bEnableCustomKeys)
    {
        create_new_custom_key = false;
        add_click("button_custom_key",
            function(e: any) 
            {  
                create_new_custom_key = true;
                $('#input_button_text').val('');
                $('#input_action_script').val('');
 
                $('#modal_custom_key').modal('show');
            }
        );

        _cm6_current_lang = 'action_sequence';
        reconfig_editor = function(new_lang: any){
            if(typeof editor !== 'undefined' )
            {
                const isJs = new_lang === 'javascript';
                editor.dispatch({
                    effects: [
                        _cm6_c_lineNumbers.reconfigure(isJs ? CM6.lineNumbers() : []),
                        _cm6_c_lint.reconfigure(isJs ? [_cm6_jshintLinter, CM6.lintGutter()] : []),
                        _cm6_c_placeholder.reconfigure(isJs
                            ? CM6.placeholder("Add example code with the menu button Add → JavaScript")
                            : CM6.placeholder("Type a single key like 'B' for bomb… or compose a sequence of actions separated by '=>'")),
                        _cm6_c_autocomplete.reconfigure(
                            isJs
                                ? CM6.autocompletion({ activateOnTyping: false })
                                : CM6.autocompletion({ override: [_cm6_actionSeqSepCompletion, _cm6_actionSeqCompletion], activateOnTyping: false })
                        )
                    ]
                });
                _cm6_current_lang = new_lang;
                $('#check_autocomplete').show();
                $('#check_livecomplete').prop('checked', true);
            }
        }
        set_complete_label = function(){
          $('#check_livecomplete_label').text(  
              $('#check_livecomplete').prop('checked') ?
              "Live complete":"Autocomplete on Ctrl+Space");
        }
        $('#check_livecomplete').change( function(){ 
            set_complete_label();
            editor.focus();
        });

        short_cut_input = document.getElementById('input_button_shortcut');
        button_delete_shortcut=$("#button_delete_shortcut");
        short_cut_input.addEventListener(
            'keydown',
            (e: any)=>{
                e.preventDefault();
                e.stopPropagation();
                short_cut_input.value=serialize_key_code(e);
                button_delete_shortcut.prop('disabled', false);
                validate_custom_key();
            }
        );
        short_cut_input.addEventListener(
            'keyup',
            (e: any)=>{
                e.preventDefault();
                e.stopPropagation();
            }
        );
        short_cut_input.addEventListener(
            'blur',
            (e: any)=>{
                e.preventDefault();
                e.stopPropagation();
                short_cut_input.value=short_cut_input.value.replace('^','').replace('^','');
            }
        );
        button_delete_shortcut.click(()=>{
            
            short_cut_input.value='';
            button_delete_shortcut.prop('disabled', true);
            validate_custom_key();
        });

        $('#modal_custom_key').on('show.bs.modal', function () {
          bind_custom_key();
        });
        // Prevent modal from closing when Escape is pressed while the CM6 editor has focus.
        // hide.bs.modal is cancelable via preventDefault() and fires before the modal actually hides.
        $('#modal_custom_key').on('hide.bs.modal', function(e: any) {
            if (typeof editor !== 'undefined' && editor.hasFocus) {
                e.preventDefault();
            }
        });

        bind_custom_key = async function () {
            $('#choose_padding a').click(function () 
            {
                 $('#button_padding').text('Btn size = '+ $(this).text() ); 
            });
            $('#choose_opacity a').click(function () 
            {
                 $('#button_opacity').text('Btn opacity = '+ $(this).text() ); 
            });

            function set_script_language(script_language: any) {
                $("#button_script_language").text(script_language);;
            }
            $('#choose_script_language a').click(function () 
            {
                let new_lang = $(this).text();
                set_script_language(new_lang);
                validate_action_script();

                reconfig_editor(new_lang);
                editor.focus();
            });

            let otherButtons=`<a class="dropdown-item ${create_new_custom_key?"active":""}" href="#" id="choose_new">&lt;new&gt;</a>`;
            for(let otherBtn of custom_keys)
            {
                let keys = otherBtn.key.split('+');
                let key_display="";
                for(key of keys)
                {
                    key_display+=`<div class="px-1" style="border-radius: 0.25em;margin-left:0.3em;background-color: var(--gray);color: white">
                    ${html_encode(key)}
                    </div>`;
                }
                otherButtons+=`<a class="dropdown-item ${!create_new_custom_key &&haptic_touch_selected.id == 'ck'+otherBtn.id ? 'active':''}" href="#" id="choose_${otherBtn.id}">
                <div style="display:flex;justify-content:space-between">
                    <div>${html_encode(otherBtn.title)}</div>
                    <div style="display:flex;margin-left:0.3em;" 
                        ${otherBtn.key==''?'hidden':''}>
                        ${key_display}
                    </div>
                </div></a>`;
            }
            
            group_list = await stored_groups();
            group_list = group_list.filter((g: any)=> g !== '__global_scope__');
            if(!group_list.includes(global_apptitle))
            {
                group_list.push(global_apptitle);
            }
            other_groups=``;
            for(group_name of group_list)
            {   
                other_groups+=`
            <option ${group_name === global_apptitle?"selected":""} value="${group_name}">${group_name}</option>
            `;
            }

            if($("#other_buttons").html().length==0)
            {
                $("#other_buttons").html(`
                <div class="dropdown">
                    <button id="button_other_action" class="ml-4 py-0 btn btn-primary dropdown-toggle text-right" type="button" data-toggle="dropdown" aria-haspopup="true" aria-expanded="false">
                    list (${custom_keys.length})
                    </button>
                    <div id="choose_action" style="min-width:250px" class="dropdown-menu dropdown-menu-right" aria-labelledby="dropdownMenuButton">
                    
                    <div style="width:100%;display:flex;justify-content:center">
                        <select onclick="event.stopPropagation();" id="select_other_group" 
                            style="width:95%"
                            class="custom-select" aria-label="Action button group">
                        ${other_groups}
                        </select>
                    </div>
                    <div id="other_buttons_content">
                    ${otherButtons}
                    </div>
                    <div class="mt-3 px-2" style="width:100%;display: grid;grid-template-columns: 1.5fr 1fr;">
                    <button type="button" id="button_delete_group" class="btn btn-danger justify-start">delete group</button>
                    <button type="button" id="button_new_group" class="btn btn-primary justify-end" style="grid-column:2/2">+ group</button>
                    </div>

                    </div>
                </div>`
                );

                document.getElementById("button_delete_group").addEventListener("click",
                    (e: any)=>{
                        e.stopPropagation();
                        if(confirm(`Delete all actions specific to group ${global_apptitle}?`))
                        {
                            delete_button_group(global_apptitle);
                            switch_to_other_group(default_app_title);                       
                        }    
                    }, false
                );
                document.getElementById("button_new_group").addEventListener("click",
                    (e: any)=>{
                        e.stopPropagation();    
                        let new_group_name = prompt(`group name`);
                        if(new_group_name!==null)
                        {
                            save_new_empty_group(new_group_name);
                            switch_to_other_group(new_group_name);
                        }
                    }, false
                );
                document.getElementById('select_other_group').onchange = function() {
                    let title=document.getElementById('select_other_group').value; 
                    switch_to_other_group(title)
                }
            }
            else
            {
                $("#button_other_action").html(`list (${custom_keys.length})`);
                $("#other_buttons_content").html(otherButtons);
                $("#select_other_group").html(other_groups);
            }

            //dont show delete group when on default group and no actions in it
            if(otherButtons.length===0 && global_apptitle === default_app_title)
                $("#button_delete_group").hide();
            else
                $("#button_delete_group").show();


            $('#choose_action a').click(function () 
            {
                let btn_id = this.id.replace("choose_","");
                if(btn_id == "new"){
                    if(create_new_custom_key)
                        return;
                    create_new_custom_key=true;
                }
                else
                {
                    create_new_custom_key=false;
                    var btn_def = custom_keys.find((el: any) =>el.id == btn_id);
                   
                    haptic_touch_selected= {id: 'ck'+btn_def.id};
                }
                bind_custom_key();
                reset_validate();
            });


            switch_to_other_group=(title: any)=>
            {
                global_apptitle = title; 
             
                get_custom_buttons(global_apptitle, 
                    function(the_buttons: any) {
                        custom_keys = the_buttons;
                        for(let param_button of call_param_buttons)
                        {
                            custom_keys.push(param_button);
                        }

                        create_new_custom_key=true;
                        
                        install_custom_keys();
                        bind_custom_key();
                    }
                );
            }

            reset_validate();
            if(create_new_custom_key)
            {
                $('#button_delete_custom_button').hide();
                $('#check_app_scope').prop('checked',true);
                $('#input_button_text').val('');
                $('#input_button_shortcut').val('');

                $('#input_action_script').val('');
                if(typeof(editor) !== 'undefined') editor.getDoc().setValue("");
                $('#button_reset_position').prop('disabled', true);
                button_delete_shortcut.prop('disabled', true);
                $('#button_padding').prop('disabled', true);
                $('#button_opacity').prop('disabled', true);
     
            }
            else
            {
                var btn_def = custom_keys.find((el: any) => ('ck'+el.id) == haptic_touch_selected.id);

                $('#button_reset_position').prop('disabled', btn_def.currentX !== undefined &&
                    btn_def.currentX==0 && btn_def.currentY==0);
     
                set_script_language(btn_def.lang);
                $('#input_button_text').val(btn_def.title);
                $('#input_button_shortcut').val(btn_def.key);
                
                let padding = btn_def.padding == undefined ? 'default':btn_def.padding ;
                $('#button_padding').text('Btn size = '+ padding );
                let opacity = btn_def.opacity == undefined ? 'default':btn_def.opacity ;
                $('#button_opacity').text('Btn opacity = '+ opacity);
                
                $('#check_app_scope').prop('checked',btn_def.app_scope);
                $('#input_action_script').val(btn_def.script);
                if(typeof(editor) !== 'undefined') editor.getDoc().setValue(btn_def.script);

                $('#button_delete_custom_button').show();
                
                button_delete_shortcut.prop('disabled',btn_def.key == "");
                $('#button_padding').prop('disabled', btn_def.title=='');
                $('#button_opacity').prop('disabled', btn_def.title=='');
     
                //show errors
                validate_action_script();
            }

            if(btn_def !== undefined && btn_def.transient !== undefined && btn_def.transient)
            {
                $('#check_app_scope_label').html(
                    '[ Transient button from preconfig; globally visible ]'
                );
                $('#check_app_scope').prop("disabled",true);
            }
            else
            {
                $('#check_app_scope').prop("disabled",false);
                set_scope_label = function (){
                    $('#check_app_scope_label').html(
                        $('#check_app_scope').prop('checked') ? 
                        '[ Currently visible only for '+global_apptitle+' ]' :
                        '[ Currently globally visible ]'
                    );
                }
                set_scope_label();
                $('#check_app_scope').change( set_scope_label ); 
            }

            
            if(is_running())
            {
                wasm_halt();
            }

            //click function
            var on_add_action = function() {
                var txt= $(this).text();

                let doc = editor.getDoc();
                let cursor = doc.getCursor();
                doc.replaceRange(txt, cursor);
                editor.focus();
                validate_action_script();
            };

            $('#predefined_actions').collapse('hide');

            //Special Keys action
            var list_actions=['Space','Comma','F1','F3','F5','F8','runStop','restore','commodore', 'Delete','Enter','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','ShiftLeft','rightShift','ControlLeft'];
            var html_action_list='';
            list_actions.forEach((element: any) => {
                html_action_list +='<a class="dropdown-item" href="#">'+element+'</a>';
            });
            $('#add_special_key').html(html_action_list);
            $('#add_special_key a').click(on_add_action);

            //joystick1 action
            var list_actions=['j1fire1','j1fire0','j1down1','j1down0','j1up1','j1up0','j1right1','j1right0','j1left1','j1left0'];
            var html_action_list='';
            list_actions.forEach((element: any) => {
                html_action_list +='<a class="dropdown-item" href="#">'+element+'</a>';
            });
            $('#add_joystick1_action').html(html_action_list);
            $('#add_joystick1_action a').click(on_add_action);


            //joystick2 action
            var list_actions=['j2fire1','j2fire0','j2down1','j2down0','j2up1','j2up0','j2right1','j2right0','j2left1','j2left0'];
            var html_action_list='';
            list_actions.forEach((element: any) => {
                html_action_list +='<a class="dropdown-item" href="#">'+element+'</a>';
            });
            $('#add_joystick2_action').html(html_action_list);
            $('#add_joystick2_action a').click(on_add_action);

            //timer action
            var list_actions=['100ms','300ms','1000ms', 'loop2{','loop3{','loop6{', '}','await_action_button_released'];
            html_action_list='';
            list_actions.forEach((element: any) => {
                html_action_list +='<a class="dropdown-item" href="#">'+element+'</a>';
            });
            $('#add_timer_action').html(html_action_list);
            $('#add_timer_action a').click(on_add_action);
            
            //system action
            var list_actions=['toggle_run','take_snapshot', 'restore_last_snapshot', 'swap_joystick', 'keyboard', 'fullscreen','menubar', 'pause', 'run', 'clipboard_paste', 'datasette_play','datasette_stop','datasette_rewind','cartButton1','cartButton2','pressCartButton1','releaseCartButton1','pressCartButton2','releaseCartButton2','toggle_action_buttons'];
            html_action_list='';
            list_actions.forEach((element: any) => {
                html_action_list +='<a class="dropdown-item" href="#">'+element+'</a>';
            });
            $('#add_system_action').html(html_action_list);
            $('#add_system_action a').click(on_add_action);

            //script action
            var list_actions=['simple while', 'peek & poke', 'API example', 'aimbot', 'keyboard combos'];
            html_action_list='';
            list_actions.forEach((element: any) => {
                html_action_list +='<a class="dropdown-item" href="#">'+element+'</a>';
            });
            $('#add_javascript').html(html_action_list);
            $('#add_javascript a').click(
                function() {
                    var txt= $(this).text();

                    var action_script_val = $('#input_action_script').val();
                    if(action_script_val.trim().length==0)
                    {
                        if(txt=='simple while')                
                            action_script_val = 'while(not_stopped(this_id))\n{\n  await action("A=>200ms");\n}';
                        else if(txt=='peek & poke')
                        {
                            action_script_val = 
`let orig_color = wasm_peek(0xD020);
for(let i=0;not_stopped(this_id);i++)
{
	wasm_poke( 0xD020, i%15);
	await action("200ms");
}
wasm_poke(0xD020, orig_color);`;
                        }
                        else if(txt=='API example')
                            action_script_val = '//example of the API\nwhile(not_stopped(this_id))\n{\n  //wait some time\n  await action("100ms");\n\n  //get information about the sprites 0..7\n  var y_light=sprite_ypos(0);\n  var y_dark=sprite_ypos(0);\n\n  //reserve exclusive port 1..2 access (manual joystick control is blocked)\n  set_port_owner(1,PORT_ACCESSOR.BOT);\n  await action(`j1left1=>j1up1=>400ms=>j1left0=>j1up0`);\n  //give control back to the user\n  set_port_owner(1,PORT_ACCESSOR.MANUAL);\n}';
                        else if(txt=='aimbot')
                            action_script_val = '//archon aimbot\nconst port_light=1, port_dark=2, sprite_light=0, sprite_dark=1;\n\nwhile(not_stopped(this_id))\n{\n  await aim_and_shoot( port_light /* change bot side here ;-) */ );\n  await action("100ms");\n}\n\nasync function aim_and_shoot(port)\n{ \n  var y_light=sprite_ypos(sprite_light);\n  var y_dark=sprite_ypos(sprite_dark);\n  var x_light=sprite_xpos(sprite_light);\n  var x_dark=sprite_xpos(sprite_dark);\n\n  var y_diff=Math.abs(y_light - y_dark);\n  var x_diff=Math.abs(x_light - x_dark);\n  var angle = shoot_angle(x_diff,y_diff);\n\n  var x_aim=null;\n  var y_aim=null;\n  if( y_diff<10 || 26<angle && angle<28 )\n  {\n     var x_rel = (port == port_dark) ? x_dark-x_light: x_light-x_dark;  \n     x_aim=x_rel > 0 ?"left":"right";   \n  }\n  if( x_diff <10 || 26<angle && angle<28)\n  {\n     var y_rel = (port == port_dark) ? y_dark-y_light: y_light-y_dark;  \n     y_aim=y_rel > 0 ?"up":"down";   \n  }\n  \n  if(x_aim != null || y_aim != null)\n  {\n    set_port_owner(port, \n      PORT_ACCESSOR.BOT);\n    await action(`j${port}left0=>j${port}up0`);\n\n    await action(`j${port}fire1`);\n    if(x_aim != null)\n     await action(`j${port}${x_aim}1`);\n    if(y_aim != null)\n      await action(`j${port}${y_aim}1`);\n    await action("60ms");\n    if(x_aim != null)\n      await action(`j${port}${x_aim}0`);\n    if(y_aim != null)\n      await action(`j${port}${y_aim}0`);\n    await action(`j${port}fire0`);\n    await action("60ms");\n\n    set_port_owner(\n      port,\n      PORT_ACCESSOR.MANUAL\n    );\n    await action("500ms");\n  }\n}\n\nfunction shoot_angle(x, y) {\n  return Math.atan2(y, x) * 180 / Math.PI;\n}';
                        else if(txt=='keyboard combos')
                            action_script_val =
`//example for key combinations
//here CTRL+1 which gives a black cursor
press_key('ControlLeft');
press_key('1');
release_key('1');
release_key('ControlLeft');`;
                        set_script_language('javascript');
                        reconfig_editor('javascript');
                    }
                    else
                    {
                        alert('Please clear the existing script code first, then try inserting the '+txt+' template again.')
                    }

                    editor.getDoc().setValue(action_script_val);
                    //$('#input_action_script').val(action_script_val);
                    editor.focus();
                    validate_action_script();
                }
            );
        };

        turn_on_full_editor = ()=>{
            const textarea = document.getElementById("input_action_script");

            // CM6 Compartments for dynamic reconfiguration
            _cm6_c_lineNumbers  = new CM6.Compartment();
            _cm6_c_lint         = new CM6.Compartment();
            _cm6_c_placeholder  = new CM6.Compartment();
            _cm6_c_theme        = new CM6.Compartment();
            _cm6_c_autocomplete = new CM6.Compartment();

            // jshint-based linter for CM6
            _cm6_jshintLinter = CM6.linter((view: any) => {
                const code = view.state.doc.toString();
                if (typeof JSHINT === 'undefined') return [];
                const wrapped = `(async function(){\n${code}\n})();`;
                JSHINT(wrapped, { esversion: 10, undef: false, asi: true, expr: true, strict: false });
                const errors = JSHINT.errors || [];
                const diagnostics = [];
                const docLines = view.state.doc.lines;
                for (const err of errors) {
                    if (!err) continue;
                    if (err.line <= 1 || err.line > docLines + 1) continue;
                    const lineNo = Math.min(Math.max((err.line || 1) - 1, 1), docLines);
                    const line   = view.state.doc.line(lineNo);
                    const from   = Math.min(line.from + Math.max(0, (err.character || 1) - 1), view.state.doc.length);
                    const to     = Math.min(Math.max(from + 1, line.from), line.to);
                    diagnostics.push({
                        from, to,
                        severity: (err.code && err.code[0] === 'W') ? 'warning' : 'error',
                        message:  err.reason
                    });
                }
                return diagnostics;
            });

            // Custom completion source: all window globals (wasm_* boosted) + property access
            const globalCompletionSource = (context: any) => {
                // Property access: console.l  /  window.document.body.s
                const dotMatch = context.matchBefore(/[\w$]+(\.[\w$]+)*\.\w*/);
                if (dotMatch) {
                    const lastDot  = dotMatch.text.lastIndexOf('.');
                    const objPath  = dotMatch.text.slice(0, lastDot);
                    try {
                        let obj = window;
                        for (const part of objPath.split('.')) {
                            obj = obj[part];
                            if (obj == null) return null;
                        }
                        const options = [];
                        const seen    = new Set();
                        let   proto   = obj;
                        while (proto !== null && proto !== Object.prototype) {
                            for (const key of Object.getOwnPropertyNames(proto)) {
                                if (seen.has(key)) continue;
                                seen.add(key);
                                const type = typeof obj[key] === 'function' ? 'function' : 'variable';
                                options.push({ label: key, type });
                            }
                            proto = Object.getPrototypeOf(proto);
                        }
                        return { from: dotMatch.from + lastDot + 1, options, validFor: /^[\w$]*$/ };
                    } catch (e: any) {}
                    return null;
                }
                // Top-level identifier: wasm_  /  cons  /  action
                const word = context.matchBefore(/[\w$]*/);
                if (!word || (word.from === word.to && !context.explicit)) return null;
                const options = [];
                const seen = new Set();
                for (const key of Object.getOwnPropertyNames(window)) {
                    try {
                        if (key.length < 2 || seen.has(key)) continue;
                        seen.add(key);
                        const val = window[key];
                        const type = typeof val === 'function' ? 'function' :
                                     (val && typeof val === 'object') ? 'namespace' : 'variable';
                        options.push({
                            label: key,
                            type,
                            boost: key.startsWith('wasm_') ? 5 : 0
                        });
                    } catch (e: any) {}
                }
                return { from: word.from, options, validFor: /^[\w$]*$/ };
            };

            // Action Sequence Script vocabulary (matches action_script.js)
            const actionSeqKeywords = [
                'pause', 'run', 'toggle_run', 'toggle_warp',
                'take_snapshot', 'keyboard', 'menubar', 'clipboard_paste',
                'fullscreen', 'restore_last_snapshot', 'swap_joystick',
                'datasette_play', 'datasette_stop', 'datasette_rewind',
                'cartButton1', 'cartButton2',
                'pressCartButton1', 'releaseCartButton1',
                'pressCartButton2', 'releaseCartButton2',
                'await_action_button_released', 'toggle_action_buttons', '}'
            ];

            // Suggests => separator right after a complete action-sequence command
            _cm6_actionSeqSepCompletion = (context: any) => {
                // Token = non-whitespace chars excluding the => separator (/[^\s=>]+/).
                const word = context.matchBefore(/[^\s=>]+/);
                if (!word) return null;
                const w = word.text;
                const keyNames = typeof key_translation_map !== 'undefined'
                    ? Object.keys(key_translation_map) : [];
                const isComplete =
                    actionSeqKeywords.includes(w)     ||
                    /^loop\d+\{$/.test(w)             ||
                    /^\d+ms$/.test(w)                 ||
                    (w.startsWith('press')   && keyNames.includes(w.slice(5)))  ||
                    (w.startsWith('release') && keyNames.includes(w.slice(7))) ||
                    /^j[12](fire|up|down|left|right)[01]$/.test(w);
                if (!isComplete) return null;
                return {
                    from: word.to,
                    options: [{ label: '=>', type: 'keyword', detail: 'next action', apply: '=>' }],
                    validFor: /^$/
                };
            };

            // Action Sequence Script autocomplete source
            _cm6_actionSeqCompletion = (context: any) => {
                // Separator suggestion: triggered when user types '='
                const eqMatch = context.matchBefore(/=+/);
                if (eqMatch && eqMatch.from < eqMatch.to) {
                    return {
                        from: eqMatch.from,
                        options: [{ label: '=>', type: 'keyword', detail: 'next action', apply: '=>' }],
                        validFor: /^=+>?$/
                    };
                }

                const word = context.matchBefore(/[^\s=>]*/);
                if (!word || (word.from === word.to && !context.explicit)) return null;

                const keyNames = typeof key_translation_map !== 'undefined'
                    ? Object.keys(key_translation_map) : [];

                // Word is already a complete command → only _cm6_actionSeqSepCompletion shows =>
                const w = word.text;
                const isComplete =
                    actionSeqKeywords.includes(w) || /^loop\d+\{$/.test(w) || /^\d+ms$/.test(w) ||
                    (w.startsWith('press')   && keyNames.includes(w.slice(5)))  ||
                    (w.startsWith('release') && keyNames.includes(w.slice(7))) ||
                    /^j[12](fire|up|down|left|right)[01]$/.test(w);
                if (isComplete) return null;

                const options = [];
                for (const kw of actionSeqKeywords) options.push({ label: kw, type: 'keyword' });

                options.push({ label: 'loop5{', type: 'function', detail: 'repeat N times' });
                options.push({ label: '500ms',  type: 'variable', detail: 'wait N ms'     });
                options.push({ label: "''",     type: 'string',   detail: 'type text',
                    apply: (view: any, _c: any, from: any, to: any) => {
                        view.dispatch({
                            changes: { from, to, insert: "''" },
                            selection: { anchor: from + 1 }
                        });
                    }
                });

                for (const key of keyNames) {
                    options.push({ label: 'press'   + key, type: 'variable', detail: 'press key'   });
                    options.push({ label: 'release' + key, type: 'variable', detail: 'release key' });
                }

                for (const port of [1, 2])
                    for (const dir of ['fire', 'up', 'down', 'left', 'right'])
                        for (const state of [0, 1]) {
                            const lbl = `j${port}${dir}${state}`;
                            options.push({ label: lbl, type: 'variable',
                                           detail: `port${port} ${dir} ${state ? 'press' : 'release'}` });
                        }

                return { from: word.from, options, validFor: /^[^\s=>]*$/ };
            };

            // app dark syntax token highlight style
            const appDarkHighlight = CM6.HighlightStyle.define([
                { tag: CM6.tags.keyword,                   color: "#659dd4" },
                { tag: CM6.tags.operator,                  color: "#d4d4d4" },
                { tag: [CM6.tags.variableName,
                         CM6.tags.local(CM6.tags.variableName)], color: "#72c3b0" },
                { tag: CM6.tags.definition(CM6.tags.variableName), color: "#ddd9ac" },
                { tag: CM6.tags.typeName,                  color: "#f07178" },
                { tag: CM6.tags.className,                 color: "#FFCB6B" },
                { tag: CM6.tags.atom,                      color: "#F78C6C" },
                { tag: CM6.tags.number,                    color: "#c19177" },
                { tag: CM6.tags.string,                    color: "#c5947a" },
                { tag: CM6.tags.comment,                   color: "#759458", fontStyle: "italic" },
                { tag: CM6.tags.propertyName,              color: "#a9dbfc" },
                { tag: CM6.tags.tagName,                   color: "#FF5370" },
                { tag: CM6.tags.meta,                      color: "#FFCB6B" },
                { tag: CM6.tags.attributeName,             color: "#C792EA" },
                { tag: CM6.tags.invalid,                   color: "#fff", backgroundColor: "#FF5370" }
            ]);

            // app dark structural theme
            const appDarkTheme = CM6.EditorView.theme({
                "&": {
                    backgroundColor: "var(--darkbg)",
                    color:           "var(--lightgray)"
                },
                ".cm-content": { caretColor: "#FFCC00" },
                "&.cm-focused .cm-cursor": { borderLeftColor: "#FFCC00" },
                ".cm-gutters": {
                    backgroundColor: "var(--darkbg)",
                    color:           "#546E7A",
                    border:          "none"
                },
                ".cm-gutterElement": { color: "#546E7A" },
                "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
                    backgroundColor: "rgba(128, 203, 196, 0.2)"
                },
                ".cm-activeLine":       { backgroundColor: "var(--dark)" },
                ".cm-activeLineGutter": { backgroundColor: "var(--dark)" },
                ".cm-matchingBracket":  { textDecoration: "underline", color: "var(--warning) !important" }
            }, { dark: true });

            const startState = CM6.EditorState.create({
                doc: textarea.value,
                extensions: [
                    _cm6_c_lineNumbers.of(CM6.lineNumbers()),
                    CM6.highlightActiveLine(),
                    CM6.indentOnInput(),
                    CM6.syntaxHighlighting(CM6.defaultHighlightStyle, { fallback: true }),
                    CM6.bracketMatching(),
                    CM6.closeBrackets(),
                    _cm6_c_autocomplete.of(CM6.autocompletion({ activateOnTyping: false })),
                    ...(()=>{ const jsSupport = CM6.javascript(); return [jsSupport, jsSupport.language.data.of({ autocomplete: globalCompletionSource })]; })(),
                    _cm6_c_lint.of([_cm6_jshintLinter, CM6.lintGutter()]),
                    CM6.keymap.of([
                        ...CM6.closeBracketsKeymap,
                        ...CM6.defaultKeymap,
                        ...CM6.historyKeymap,
                        ...CM6.completionKeymap,
                        CM6.indentWithTab,
                        { key: "Ctrl-Space", run: CM6.startCompletion }
                    ]),
                    CM6.history(),
                    _cm6_c_placeholder.of(CM6.placeholder("Add example code with the menu button Add → JavaScript")),
                    _cm6_c_theme.of([]),
                    CM6.EditorView.lineWrapping,
                    CM6.EditorView.updateListener.of((update: any) => {
                        if (update.docChanged) {
                            textarea.value = update.view.state.doc.toString();
                            if (update.transactions.some((tr: any) => tr.isUserEvent("input.type") || (tr.isUserEvent("input.complete") && _cm6_current_lang !== 'javascript'))) {
                                const check_livecomplete = $('#check_livecomplete');
                                if (check_livecomplete.is(":visible") && check_livecomplete.prop('checked')) {
                                    const pos      = update.state.selection.main.head;
                                    const lastChar = update.state.doc.sliceString(pos - 1, pos);
                                    if (/[\w$.]/.test(lastChar)) {
                                        requestAnimationFrame(() => CM6.startCompletion(update.view));
                                    }
                                }
                            }
                            validate_action_script();
                        }
                        if (update.selectionSet && !update.docChanged
                                && _cm6_current_lang !== 'javascript') {
                            const view = update.view;
                            setTimeout(() => CM6.startCompletion(view), 10);
                        }
                    })
                ]
            });

            // Insert editor right after the textarea
            const editorWrapper = document.createElement('div');
            textarea.insertAdjacentElement('afterend', editorWrapper);

            editor = new CM6.EditorView({
                state: startState,
                parent: editorWrapper
            });
            textarea.style.display = 'none';

            // Keep focus/cursor in the editor when Escape is pressed.
            // Bubble-phase listener on editor.dom: CM6 handles Escape first (e.g. closes
            // the autocomplete popup), then we stop the event before it reaches the
            // Bootstrap modal, whose keydown handler would otherwise steal focus.
            editor.dom.addEventListener('keydown', (event: any) => {
                if (event.key === "Escape") {
                    event.stopPropagation();
                }
            });

            // Compatibility shims to keep existing CM5-style API calls working
            editor.save = () => { textarea.value = editor.state.doc.toString(); };
            editor.toTextArea = () => {
                editor.destroy();
                editorWrapper.remove();
                textarea.style.display = '';
                editor = undefined;
            };
            editor.getDoc = () => ({
                setValue: (val: any) => editor.dispatch({
                    changes: { from: 0, to: editor.state.doc.length, insert: val }
                }),
                getCursor:    () => editor.state.selection.main.head,
                replaceRange: (text: any, pos: any) => editor.dispatch({
                    changes: { from: pos, insert: text }
                })
            });

            editor.dispatch({ effects: _cm6_c_theme.reconfigure([appDarkTheme,
                CM6.syntaxHighlighting(appDarkHighlight)]) });
            reconfig_editor($("#button_script_language").text());
            editor.dom.style.width    = "100%";
            editor.dom.style.minHeight = "60px";

            $("#button_script_add, #button_script_language").each(function(){
                $(this).prop('disabled', false)
                       .removeClass("btn-secondary")
                       .addClass("btn-primary");
            });
        }



        //CM6 (jshint + codemirror6 bundle) is loaded statically in shell.html header
        $('#modal_custom_key').on('shown.bs.modal', function () 
        {
            turn_on_full_editor();
        });



        $('#modal_custom_key').on('hidden.bs.modal', function () {
            if(typeof editor != 'undefined')
            {
                editor.toTextArea();
            }
            create_new_custom_key=false;
        
            if(is_running())
            {
                wasm_run();
            }

        });


        $('#input_button_text').keyup( function () {
            validate_custom_key(); 
            let empty=document.getElementById('input_button_text').value =='';
            $('#button_padding').prop('disabled', empty);
            $('#button_opacity').prop('disabled', empty);
            return true;
        } );
        $('#input_action_script').keyup( function () {validate_action_script(); return true;} );


        $('#button_reset_position').click(function(e: any) 
        {
            var btn_def = custom_keys.find((el: any) => ('ck'+el.id) == haptic_touch_selected.id);
            if(btn_def != null)
            {
                btn_def.currentX=0;
                btn_def.currentY=0;
                btn_def.position= "top:50%;left:50%";
                install_custom_keys();
                $('#button_reset_position').prop('disabled',true);
                save_custom_buttons(global_apptitle, custom_keys);
            }
        });

        $('#button_save_custom_button').click(async function(e: any) 
        {
            editor.save();
            if( (await validate_custom_key_form()) == false)
                return;

            let padding = $('#button_padding').text().split("=")[1].trim();
            let opacity = $('#button_opacity').text().split("=")[1].trim();
            if(create_new_custom_key)
            {
                //create a new custom key buttom  
                let new_button={  id: custom_keys.length
                      ,title: $('#input_button_text').val()
                      ,key: $('#input_button_shortcut').val()
                      ,app_scope: $('#check_app_scope').prop('checked')
                      ,script:  $('#input_action_script').val()
                      ,position: "top:50%;left:50%"
                      ,lang: $('#button_script_language').text()
                    };
                if(padding != 'default')
                {
                    new_button.padding=padding;
                }
                if(opacity != 'default')
                {
                    new_button.opacity=opacity;
                }
                custom_keys.push(new_button);

                movable_action_buttons=true;
                $('#movable_action_buttons_in_settings_switch').prop('checked', movable_action_buttons);
                set_move_action_buttons_label();

                install_custom_keys();
                create_new_custom_key=false;
            }
            else
            {
                var btn_def = custom_keys.find((el: any) => ('ck'+el.id) == haptic_touch_selected.id);
                btn_def.title = $('#input_button_text').val();
                btn_def.key = $('#input_button_shortcut').val();
                btn_def.app_scope = $('#check_app_scope').prop('checked');
                btn_def.script = $('#input_action_script').val();
                btn_def.lang = $('#button_script_language').text();
                btn_def.padding=padding;
                if(padding == 'default')
                {
                    delete btn_def.padding;    
                }
                btn_def.opacity=opacity;
                if(opacity == 'default')
                {
                    delete btn_def.opacity;    
                }
                install_custom_keys();
            }
            $('#modal_custom_key').modal('hide');
            save_custom_buttons(global_apptitle, custom_keys);
        });

        $('#button_delete_custom_button').click(function(e: any) 
        {
            let id_to_delete =haptic_touch_selected.id.substring(2);

            get_running_script(id_to_delete).stop_request=true;

            custom_keys =custom_keys.filter((el: any) => +el.id != id_to_delete);            
            install_custom_keys();
            $('#modal_custom_key').modal('hide');
            save_custom_buttons(global_apptitle, custom_keys);
        });

        custom_keys = [];
        action_scripts= {};

        get_custom_buttons(global_apptitle, 
            function(the_buttons: any) {
                custom_keys = the_buttons;                
                for(let param_button of call_param_buttons)
                {
                    custom_keys.push(param_button);
                }
                install_custom_keys();
            }
        );
        //install_custom_keys();
    }

    // Start with the floating chrome only; menu panel stays closed until toggled.
    set_menu_toggle_icon(false);
    return;
}

//---- start custom keys ------
    function install_custom_keys(){
        //requesting to stop all scripts ... because the custom keys are going to be removed
        //and there is no way to stop their script by clicking the removed button again ...
        stop_all_scripts();

        //remove all existing custom key buttons
        $(".custom_key").remove();
        
        //insert the new buttons
        custom_keys.forEach(function (element: any, i: any) {
            element.id = element.transient !== undefined && element.transient ? element.id : i;

            if(element.transient && element.title == undefined ||
                element.title=="")
            {//don't render transient buttons if no title
                return;
            }

            var btn_html='<button id="ck'+element.id+'" class="btn btn-secondary btn-sm custom_key" style="position:absolute;'+element.position+';';
            if(element.transient)
            {
                btn_html += 'border-width:3px;border-color: rgb(100, 133, 188);'; //cornflowerblue=#6495ED
            }
            else if(element.app_scope==false)
            {
                btn_html += 'border-width:3px;border-color: #99999999;';
            }
            if(element.padding != undefined && element.padding != 'default')
            {
                btn_html += '--padding:'+element.padding+'em;';
            }
            if(element.opacity != undefined && element.opacity != 'default')
            {
                btn_html += 'opacity:'+element.opacity+' !important;';
            }
            if(movable_action_buttons)
            {
                btn_html += 'box-shadow: 0.12em 0.12em 0.5em rgba(0, 0, 0, 0.9);';
            }

            btn_html += 'touch-action:none">'+html_encode(element.title)+'</button>';

            $('#div_canvas').append(btn_html);
            action_scripts["ck"+element.id] = element.script;

            let custom_key_el = document.getElementById(`ck${element.id}`);
            
            // Set position via CSS custom properties
            if(element.currentX) {
                custom_key_el.style.setProperty('--tx', element.currentX + 'px');
                custom_key_el.style.setProperty('--ty', element.currentY + 'px');
            }
            if(!movable_action_buttons)
            {//when action buttons locked
             //process the mouse/touch events immediatly, there is no need to guess the gesture
                let action_function = function(e: any) 
                {
                    e.stopImmediatePropagation();
                    e.preventDefault();
                    var action_script = action_scripts['ck'+element.id];

                    let running_script=get_running_script(element.id);                    
                    if(running_script.running == false)
                    {
                      running_script.action_button_released = false;
                    }
                    
                    custom_key_el.setAttribute('key-state', 'pressed');
                    
                    execute_script(element.id, element.lang, action_script);

                };
                let mark_as_released = function(e: any) 
                {
                    e.stopImmediatePropagation();
                    e.preventDefault();
                    get_running_script(element.id).action_button_released = true;
                    custom_key_el.setAttribute('key-state', '');
                };

                custom_key_el.addEventListener("pointerdown", (e: any)=>{
                    custom_key_el.setPointerCapture(e.pointerId);
                    action_function(e);
                },false);
                custom_key_el.addEventListener("pointerup", mark_as_released,false);
                custom_key_el.addEventListener("lostpointercapture", mark_as_released);
                custom_key_el.addEventListener("touchstart",(e: any)=>e.stopImmediatePropagation());
   
            }
            else
            {
                add_pencil_support(custom_key_el);
                custom_key_el.addEventListener("click",(e: any)=>
                {
                    e.stopImmediatePropagation();
                    e.preventDefault();      
                    //at the end of a drag ignore the click
                    if(just_dragged)
                        return;
    
                    var action_script = action_scripts['ck'+element.id];

                    custom_key_el.setAttribute('key-state', 'pressed');
                    setTimeout(() => custom_key_el.setAttribute('key-state', ''), 200);
                    
                    get_running_script(element.id).action_button_released = true;
                    execute_script(element.id, element.lang, action_script);
                });
            }


        });

        if(movable_action_buttons)
        {
            install_drag();
        }
        for(b of call_param_buttons)
        {   //start automatic run actions built from a call param
            if(b.run)
            {
                if(b.auto_started === undefined)
                {//only start one time
                    execute_script(b.id, b.lang, b.script);
                    b.auto_started = true;
                }

                if(get_running_script(b.id).running)
                {//if it still runs  
                    $('#ck'+b.id).css("background-color", "var(--red)");
                }
            }
        }
    }


    function install_drag()
    {
        dragItems = [];
        container = document;

        active = false;
        currentX=0;
        currentY=0;
        initialX=0;
        initialY=0;
    
        xOffset = { };
        yOffset = { };

        custom_keys.forEach(function (element: any, i: any) {
            dragItems.push(document.querySelector("#ck"+element.id));
            xOffset["ck"+element.id] = element.currentX;
            yOffset["ck"+element.id] = element.currentY;
        });

        container.addEventListener("pointerdown", dragStart, false);
        container.addEventListener("pointerup", dragEnd, false);
        container.addEventListener("pointermove", drag, false);
    }


    function dragStart(e: any) {
      if (dragItems.includes(e.target)) {  
        //console.log('drag start:' +e.target.id);  
        dragItem = e.target;
        active = true;
        haptic_active=false;
        timeStart = Date.now(); 

        if(xOffset[e.target.id] === undefined)
        {
            xOffset[e.target.id] = 0;
            yOffset[e.target.id] = 0;
        }
        currentX = xOffset[e.target.id];
        currentY = yOffset[e.target.id];
        startX = currentX;
        startY = currentY;        

        
        setTimeout(() => {
            checkForHapticTouch(e);
        }, 600);
        

        if (e.type === "touchstart") {
            initialX = e.touches[0].clientX - xOffset[e.target.id];
            initialY = e.touches[0].clientY - yOffset[e.target.id];
        } else {
            initialX = e.clientX - xOffset[e.target.id];
            initialY = e.clientY - yOffset[e.target.id];
        }

        just_dragged=false;
      }
    }



    function checkForHapticTouch(e: any)
    {
        if(active)
        {
            var dragTime = Date.now()-timeStart;
            if(!just_dragged && dragTime > 300)
            {
                haptic_active=true;
                haptic_touch_selected= e.target;
                $('#modal_custom_key').modal('show');
            }
        }
    }


    function dragEnd(e: any) {
      if (active) {
        //console.log('drag end:' +e.target.id);  
 
        if(!haptic_active)
        {
            checkForHapticTouch(e);
        }
        initialX = currentX;
        initialY = currentY;

        var ckdef = custom_keys.find((el: any) => ('ck'+el.id) == dragItem.id); 
        
        if(ckdef.currentX === undefined)
        {
            ckdef.currentX = 0;
            ckdef.currentY = 0;
        }

        if(just_dragged)
        {
            ckdef.currentX = currentX;
            ckdef.currentY = currentY;
         
            //save new position
            save_custom_buttons(global_apptitle, custom_keys);
        }
        
        dragItem = null;
        active = false;
      }
    }

    function drag(e: any) {
      if (active && !haptic_active) {
        e.preventDefault();

        if(dragItems.includes(e.target) && e.target != dragItem)
          return; // custom key is dragged onto other custom key, don't allow that
 
       // console.log('drag:' +e.target.id);  

        if (e.type === "touchmove") {
          currentX = e.touches[0].clientX - initialX;
          currentY = e.touches[0].clientY - initialY;
        } else {
          currentX = e.clientX - initialX;
          currentY = e.clientY - initialY;
        }
 
        if(!just_dragged)
        {
            const magnetic_force=5.25;
            just_dragged = Math.abs(xOffset[e.target.id]-currentX)>magnetic_force || Math.abs(yOffset[e.target.id]-currentY)>magnetic_force;
        }
        if(just_dragged)
        { 
            xOffset[e.target.id] = currentX;
            yOffset[e.target.id] = currentY;

            setTranslate(currentX, currentY, dragItem);
        }
      }
    }

    function setTranslate(xPos: any, yPos: any, el: any) {
     //   console.log('translate: x'+xPos+' y'+yPos+ 'el=' +el.id);  
      el.style.setProperty('--tx', xPos + 'px');
      el.style.setProperty('--ty', yPos + 'px');
    }

//---- end custom key ----

function loadTheme() {
    // Always dark — overwrite any previously saved light preference and ignore URL dark=false.
    get_parameter_link();
    save_setting('dark_switch', true);
    document.body.setAttribute('data-theme', 'dark');
}
  
PAL_VIC=true;
function chrome_top_inset_px() {
        // Leave room for floating pause/play + keyboard buttons + notch/safe-area.
        var safeTop = 0;
        try {
            var probe = getComputedStyle(document.documentElement).getPropertyValue('env(safe-area-inset-top)');
            // env() often empty on desktop; fall back to body padding via a CSS var if set.
        } catch (e: any) {}
        var btn = document.getElementById('button_show_menu');
        var btnH = btn ? Math.max(btn.offsetHeight, 40) : 40;
        // Match CSS: env(safe-area-inset-top) + 6px offset + button height + small gap.
        var cssSafe = parseFloat(getComputedStyle(document.body).getPropertyValue('--pwa64-safe-top')) || 0;
        if (!cssSafe) {
            // Read from a floating button's computed top when available.
            if (btn) {
                var topStr = getComputedStyle(btn).top;
                var topPx = parseFloat(topStr);
                if (!isNaN(topPx)) {
                    return Math.round(topPx + btnH + 8);
                }
            }
        }
        return Math.round(cssSafe + 6 + btnH + 8);
    }
function scaleVMCanvas() {
        // Use the live SDL framebuffer size (set by calculate_viewport), not the
        // stale 428-era hardcodes — those (~1.34) disagree with today's Texture
        // crop (PAL border ~384x270 ≈ 1.42; borderless ~322x202 ≈ 1.59) and stretch
        // the image so the C64 border looks wrong / gets clipped.
        var canvasEl = document.getElementById('canvas') as HTMLCanvasElement | null;
        var src_width = (canvasEl && canvasEl.width > 0) ? canvasEl.width : (428 - 2 * 33);
        var src_height = (canvasEl && canvasEl.height > 0) ? canvasEl.height : (276 + (PAL_VIC ? -6 : 4));
        if (src_width < 1) src_width = 1;
        if (src_height < 1) src_height = 1;
        var src_ratio = src_width / src_height;
        var inv_src_ratio = src_height / src_width;

        var chromeInset = chrome_top_inset_px();
        if (chromeInset < 0) chromeInset = 0;
        // Classify on the full window (not chrome-shrunk height) so borderline
        // sizes stay consistent with letterboxing; then fit narrow into the
        // leftover box so #div_canvas { overflow:hidden } does not clip.
        var wratio = window.innerWidth / Math.max(1, window.innerHeight);
        var isNarrow = wratio < src_ratio;
        document.body.classList.toggle('layout-narrow', isNarrow);
        document.body.classList.toggle('layout-wide', !isNarrow);

        var topPos = 0;
        if (isNarrow)
        {
            var availW = window.innerWidth;
            var availH = Math.max(1, window.innerHeight - chromeInset);
            var cssW = availW;
            var cssH = cssW * inv_src_ratio;
            if (cssH > availH)
            {
                cssH = availH;
                cssW = cssH * src_ratio;
            }
            $("#canvas").css("width", Math.round(cssW) + 'px');
            $("#canvas").css("height", Math.round(cssH) + 'px');
            // Keep top-aligned under floating chrome whether keyboard/vjoy
            // occupy the bottom — do not recenter into leftover space.
            topPos = chromeInset;
        }
        else
        {
            // Wide: fill vertical height, center horizontally; side gutters for chrome.
            if (use_wide_screen)
            {
                $("#canvas").css("width", "100%");
            }
            else
            {
                $("#canvas").css("width", Math.round(window.innerHeight * src_ratio) + 'px');
            }
            $("#canvas").css("height", "100%");
            topPos = 0;
        }

        $("#canvas").css("top", topPos + 'px');
    };



    function register_v_joystick()
    {
        if(v_joystick!=null)
            return;
        document.body.classList.add('touch-joystick-on');
        v_joystick	= new VirtualJoystick({
            container	: document.getElementById('div_canvas'),
            mouseSupport	: true,
            strokeStyle	: 'white',
            stickRadius	: 118,
            limitStickTravel: true,
            stationaryBase: stationaryBase
        });
        v_joystick.addEventListener('touchStartValidation', function(event: any){
            var touches = event.changedTouches;
            var touch =null;
            if(touches !== undefined)
                touch= touches[0];
            else
                touch = event;//mouse emulation    
            const is_left_half = touch.pageX < window.innerWidth / 2;
            return left_handed ? !is_left_half : is_left_half;
        });
       
        // one on the right of the screen
        v_fire	= new VirtualJoystick({
            container	: document.getElementById('div_canvas'),
            strokeStyle	: 'red',
            limitStickTravel: true,
            stickRadius	: 0,
            mouseSupport	: true		
        });
        v_fire.addEventListener('touchStartValidation', function(event: any){
            var touches = event.changedTouches;
            var touch =null;
            if(touches !== undefined)
                touch= touches[0];
            else
                touch = event;//mouse emulation    
            const is_right_half = touch.pageX >= window.innerWidth / 2;
            return left_handed ? !is_right_half : is_right_half;
        });
    }

    function unregister_v_joystick()
    {   
        if(v_joystick != null)
        {
            v_joystick.destroy();
            v_joystick=null;
        }
        if(v_fire != null)
        {
            v_fire.destroy();
            v_fire=null;
        }
        document.body.classList.remove('touch-joystick-on');
    }


    function is_running()
    {
        return running;
    }

    try {
        const start_system_resume = function() {
            try {
                if(typeof init_system_resume === 'function')
                    init_system_resume();
            } catch (e: any) { console.error(e); }
        };
        // vc64.js is async and can reach postRun before later classic scripts
        // in this bundle have initialised their const bindings.
        if(document.readyState === 'loading')
            document.addEventListener('DOMContentLoaded', start_system_resume);
        else
            start_system_resume();
    } catch (e: any) { console.error(e); }

function emit_string(keys_to_emit_array: any, type_first_key_time: any=200, release_delay_in_ms: any=50)
{  
    // Set the initial delay for the first key (in frames)
    var delay = type_first_key_time / 50;
    var release_delay = release_delay_in_ms / 50;
    if(release_delay<1)
    {
        release_delay = 1;
    }
    for(the_key of keys_to_emit_array)
    {
        console.log(the_key);
        var c64code = translateKey2(the_key, the_key/*.toLowerCase()*/);
        if(c64code !== undefined)
        {
            if(c64code.modifier != null)
            {
                wasm_schedule_key(c64code.modifier[0], c64code.modifier[1], 1, delay);
                delay=0;
            }
            wasm_schedule_key(c64code.raw_key[0], c64code.raw_key[1], 1, delay);

            delay=release_delay;
            if(c64code.modifier != null)
            {
                wasm_schedule_key(c64code.modifier[0], c64code.modifier[1], 0, delay);
                delay=0;
            }
            wasm_schedule_key(c64code.raw_key[0], c64code.raw_key[1], 0, delay);
            delay=1;
        }
    }
}
function emit_key(the_key: any, type_first_key_time: any=200, release_delay_in_ms: any=50)
{  
    // Set the initial delay for the first key (in frames)
    var delay = type_first_key_time / 50;
    var release_delay = delay + release_delay_in_ms / 50;
    if(release_delay<1)
    {
        release_delay = 1;
    }
    console.log(the_key);
    var c64code = translateKey2(the_key, the_key/*.toLowerCase()*/);
    if(c64code !== undefined)
    {
        if(c64code.modifier != null)
        {
            wasm_schedule_key(c64code.modifier[0], c64code.modifier[1], 1, delay);
        }
        wasm_schedule_key(c64code.raw_key[0], c64code.raw_key[1], 1, delay);

        if(c64code.modifier != null)
        {
            wasm_schedule_key(c64code.modifier[0], c64code.modifier[1], 0, release_delay);
        }
        wasm_schedule_key(c64code.raw_key[0], c64code.raw_key[1], 0, release_delay);
    }
}


function hide_all_tooltips()
{
    // Tooltips removed from the UI; keep a no-op for any leftover call sites.
}
    
add_pencil_support = (element: any) => {
    let isPointerDown = false;
    let pointerId = null;

    element.addEventListener('pointerdown', (event: any) => {
        if (event.pointerType === 'pen') {
            isPointerDown = true;
            pointerId = event.pointerId;
        }
    });

    element.addEventListener('pointerup', (event: any) => {
        if (isPointerDown && event.pointerId === pointerId) {
            isPointerDown = false;
            pointerId = null;

            const clickEvent = new MouseEvent('click', {
                bubbles: true,
                cancelable: true,
            });

            element.focus();
            element.dispatchEvent(clickEvent);      
        }
    });

    element.addEventListener('pointercancel', (event: any) => {
        if (event.pointerType === 'pen') {
            isPointerDown = false;
            pointerId = null;
        }
    });
}

