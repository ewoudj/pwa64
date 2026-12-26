// @ts-nocheck
/** Classic host script — migrate off @ts-nocheck incrementally. */
//-- indexedDB API
_db = null;
_db_init_called=false;
_db_wait_counter=0;
_db_retries=0;
const _sleep = (milliseconds: any) => {
  return new Promise((resolve: any) => setTimeout(resolve, milliseconds));
}
async function db(){
  let me_called_init=false;
  //wait until _db created
  while(_db==null)
  {
    if(_db_init_called==false)
    {
      _db_init_called=true;
      me_called_init=true;

      if(_db_retries>2)
      {
        let msg=`cannot open database... are you using private/incognito browsing? To enable storage use a normal browser window...`;
        _db_retries=0;
        _db_init_called=false;
        throw new Error(msg);
      }
      console.error(`opening db ... ${_db_retries+1}.try`);
      initDB();
      _db_retries+=1;
    }
    let wait_time=100;
    await _sleep(wait_time);
    if(me_called_init)
    {
      _db_wait_counter+=wait_time;
    }
    
    if(_db_wait_counter > 1500)
    {//if opening db takes too long, retry
        _db_init_called = false;
        _db_wait_counter=0;
        _me_called_init=false;
    }
  }  
  return _db;
}


const APP_DB_NAME = 'db';
const LEGACY_DB_NAME = 'vc64db';
const APP_DB_VERSION = 9;

function ensure_app_db_schema(db: any, upgrade_tx: any, oldVersion: any) {
  switch (oldVersion) {
      case 0:
          //no db
          break;
      default:
          break;
  }
  if(!db.objectStoreNames.contains('snapshots'))
  {
     var snapshot_store=db.createObjectStore('snapshots', {keyPath: 'id', autoIncrement: true});
     snapshot_store.createIndex("title", "title", { unique: false });
  }
  if(!db.objectStoreNames.contains('apps'))
  {
     var apps_store=db.createObjectStore('apps', {keyPath: 'title'}); 
  }

  //db.deleteObjectStore('custom_buttons');
  if(!db.objectStoreNames.contains('custom_buttons'))
  {
     //alert("create two local object stores");
     var custom_buttons_store=db.createObjectStore('custom_buttons', {keyPath: 'title'});
  }

  if(!db.objectStoreNames.contains('media_files'))
  {
     var media_store=db.createObjectStore('media_files', {keyPath: 'id', autoIncrement: true});
     media_store.createIndex("name", "name", { unique: false });
     media_store.createIndex("lastUsed", "lastUsed", { unique: false });
     media_store.createIndex("contentHash", "contentHash", { unique: false });
     media_store.createIndex("lastRun", "lastRun", { unique: false });
  }
  else if(upgrade_tx && upgrade_tx.objectStore)
  {
     var existing_media = upgrade_tx.objectStore('media_files');
     if(existing_media && existing_media.indexNames && !existing_media.indexNames.contains('contentHash'))
     {
        existing_media.createIndex("contentHash", "contentHash", { unique: false });
     }
     if(existing_media && existing_media.indexNames && !existing_media.indexNames.contains('lastRun'))
     {
        existing_media.createIndex("lastRun", "lastRun", { unique: false });
     }
  }
  // Hidden last-session snapshot for best-effort resume. Not part of the user snapshot list.
  if(!db.objectStoreNames.contains('system_resume'))
  {
     db.createObjectStore('system_resume', {keyPath: 'id'});
  }
  // Hidden snapshots of previously run media. Not part of the user snapshot list.
  if(!db.objectStoreNames.contains('medium_runs'))
  {
     var medium_runs_store = db.createObjectStore('medium_runs', {keyPath: 'id', autoIncrement: true});
     medium_runs_store.createIndex('created', 'created', { unique: false });
  }
  // Per library-item settings, play counts, and play time.
  if(!db.objectStoreNames.contains('library_items'))
  {
     db.createObjectStore('library_items', {keyPath: 'id'});
  }
}

function idb_request_to_promise(req: any) {
  return new Promise((resolve: any, reject: any) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function legacy_db_exists() {
  try {
    if (typeof indexedDB.databases === 'function') {
      const list = await indexedDB.databases();
      return list.some((d: any) => d && d.name === LEGACY_DB_NAME);
    }
  } catch (_e: any) {}

  // Fallback when databases() is unavailable: open once; if we created it, delete and treat as absent.
  return await new Promise((resolve: any) => {
    let created = false;
    const req = indexedDB.open(LEGACY_DB_NAME);
    req.onupgradeneeded = function () { created = true; };
    req.onerror = function () { resolve(false); };
    req.onsuccess = function () {
      const legacy = req.result;
      legacy.close();
      if (created) {
        try { indexedDB.deleteDatabase(LEGACY_DB_NAME); } catch (_e: any) {}
        resolve(false);
      } else {
        resolve(true);
      }
    };
  });
}

async function copy_object_store(legacy_db: any, new_db: any, store_name: any) {
  if (!legacy_db.objectStoreNames.contains(store_name) || !new_db.objectStoreNames.contains(store_name))
    return;
  const rows = await idb_request_to_promise(
    legacy_db.transaction(store_name, 'readonly').objectStore(store_name).getAll()
  );
  if (!rows || rows.length === 0)
    return;
  await new Promise((resolve: any, reject: any) => {
    const tx = new_db.transaction(store_name, 'readwrite');
    const store = tx.objectStore(store_name);
    for (const row of rows) {
      store.put(row);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function migrate_legacy_vc64db_if_needed() {
  if (!(await legacy_db_exists()))
    return;

  let already_has_db = false;
  try {
    if (typeof indexedDB.databases === 'function') {
      const list = await indexedDB.databases();
      already_has_db = list.some((d: any) => d && d.name === APP_DB_NAME);
    }
  } catch (_e: any) {}
  if (already_has_db)
    return;

  const legacy_db = await new Promise((resolve: any, reject: any) => {
    const req = indexedDB.open(LEGACY_DB_NAME);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });

  try {
    const new_db = await new Promise((resolve: any, reject: any) => {
      const req = indexedDB.open(APP_DB_NAME, APP_DB_VERSION);
      req.onupgradeneeded = function (event: any) {
        ensure_app_db_schema(req.result, req.transaction, event.oldVersion);
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });

    try {
      const store_names = ['snapshots', 'apps', 'custom_buttons', 'media_files'];
      for (const name of store_names) {
        await copy_object_store(legacy_db, new_db, name);
      }
      console.log(`migrated IndexedDB ${LEGACY_DB_NAME} → ${APP_DB_NAME}`);
    } finally {
      new_db.close();
    }
  } finally {
    legacy_db.close();
  }

  try {
    indexedDB.deleteDatabase(LEGACY_DB_NAME);
  } catch (_e: any) {}
}

function initDB() {  
  window.addEventListener('unhandledrejection', function(event: any) {
    alert("Error: " + event.reason.message);
  });

  (async () => {
    try {
      await migrate_legacy_vc64db_if_needed();
    } catch (e: any) {
      console.error('IndexedDB migration from vc64db failed', e);
    }

    let openReq = indexedDB.open(APP_DB_NAME, APP_DB_VERSION);

    openReq.onupgradeneeded = function (event: any){
        ensure_app_db_schema(openReq.result, openReq.transaction, event.oldVersion);
    };
    openReq.onerror = function() { 
      console.error("Error", openReq.error);
      _db_wait_counter=1600; //flag this wait as unsuccessful 
      /*alert('error while open db: '+openReq.error);*/
    }
    openReq.onsuccess = function() {
        _db=openReq.result;
    }
  })();
}


async function save_snapshot(the_name: any, the_data: any) {
  //beim laden in die drop zone den Titel merken
  //dann beim take snapshot, den titel automatisch mitgeben
  //im Snapshotbrowser jeden titel als eigene row darstellen
  //erste row autosnapshot, danach kommen die Titel
  //extra user snapshot ist dann unnötig
  // media_names: JS-only display labels (not inside the .vc64 blob).
  var media_names = null;
  try {
    if(typeof collect_device_media_names === 'function')
      media_names = collect_device_media_names();
  } catch (e: any) {}
  let run_duration_ms: number | undefined;
  try {
    if(typeof library_item_current_run_duration_ms === 'function')
      run_duration_ms = library_item_current_run_duration_ms();
  } catch (e: any) {}
  let the_snapshot: any = {
    title: the_name,
    data: the_data,
    created: Date.now(),
    media_names: media_names
  };
  if(run_duration_ms != null && Number.isFinite(Number(run_duration_ms)))
    the_snapshot.run_duration_ms = Math.max(0, Math.round(Number(run_duration_ms)));

  let tx_apps = (await db()).transaction('apps', 'readwrite');
  let req_apps = tx_apps.objectStore('apps').put({title: the_name});
  req_apps.onsuccess= function(e: any){ 
        console.log("wrote app with id="+e.target.result)        
  };


  let tx = (await db()).transaction('snapshots', 'readwrite');
  tx.oncomplete = function() {
    console.log("Transaction is complete");
  };
  tx.onabort = function() {
    console.log("Transaction is aborted");
  };
 
  try {
    let req = tx.objectStore('snapshots').add(the_snapshot);
    req.onsuccess= function(e: any){ 
        console.log("wrote snapshot with id="+e.target.result)        
    };
    req.onerror = function(e: any){ 
        console.error("could not write snapshot: ",  req.error) 
    };
  } catch (err: any) {
    if (err.name == 'ConstraintError') {
      alert("A snapshot with that name already exists.");
    } else {
      throw err;
    }
  }
}

async function get_stored_app_titles(callback_fn: any)
{
  let transaction = (await db()).transaction("apps"); // readonly
  let apps = transaction.objectStore("apps");

  let request = apps.getAllKeys();

  request.onsuccess = function() {
      if (request.result !== undefined) {
          callback_fn(request.result);
      } else {
          console.log("No titles found");
      }
  };
}

function stored_app_titles() {
  return new Promise((resolve: any, reject: any) => {
    get_stored_app_titles((result: any) => {
        resolve(result);
    });
  });
}

function get_snapshots_for_app_title(app_title: any)
{
    return new Promise(async (resolve: any, reject: any) => {
      let transaction = (await db()).transaction("snapshots"); 
      let snapshots = transaction.objectStore("snapshots");
      let titleIndex = snapshots.index("title");
      let request = titleIndex.getAll(app_title);

      request.onsuccess = function() {
          resolve(request.result);
      };
    });
}


async function get_snapshot_per_id(the_id: any, callback_fn: any)
{
    let transaction = (await db()).transaction("snapshots"); 
    let snapshots = transaction.objectStore("snapshots");
 
    let request = snapshots.get(parseInt(the_id));

    request.onsuccess = function() {
        callback_fn(request.result);
    };
}

function delete_snapshot_per_id(the_id: any)
{
  get_snapshot_per_id(the_id, 
  async function(the_snapshot: any) {
    let transaction = (await db()).transaction("snapshots", 'readwrite'); 
    let snapshots = transaction.objectStore("snapshots");
    snapshots.delete(parseInt(the_id));
    //check if this was the last snapshot of the game title 
    get_snapshots_for_app_title(0, the_snapshot.title, 
      async function (ctx: any, app_title: any, snapshot_list: any) {
        if(snapshot_list.length == 0)
        {//when it was the last one, then also delete the app title
          let tx_apps = (await db()).transaction("apps", 'readwrite'); 
          let apps = tx_apps.objectStore("apps");
          apps.delete(app_title);
        }
      }
    );
  });
}


const SYSTEM_RESUME_ID = 'current';

function system_resume_store_ready(database: any)
{
  return database && database.objectStoreNames && database.objectStoreNames.contains('system_resume');
}

async function save_system_resume(record: any)
{
  let database = await db();
  if(!system_resume_store_ready(database))
  {
    console.error('system_resume store missing — reload after update');
    return false;
  }
  let row = {
    id: SYSTEM_RESUME_ID,
    data: record && record.data,
    screenshot: record && record.screenshot ? String(record.screenshot) : '',
    created: record && record.created ? record.created : Date.now(),
    media_names: record && record.media_names ? record.media_names : null,
    app_title: record && record.app_title ? String(record.app_title) : '',
    medium_name: record && record.medium_name ? String(record.medium_name) : '',
    run_duration_ms: record && record.run_duration_ms != null && Number.isFinite(Number(record.run_duration_ms))
      ? Math.max(0, Math.round(Number(record.run_duration_ms)))
      : undefined
  };
  let tx = database.transaction('system_resume', 'readwrite');
  let store = tx.objectStore('system_resume');
  return await new Promise((resolve: any, reject: any) => {
    let req = store.put(row);
    req.onerror = function() {
      console.error('could not write system resume:', req.error);
      reject(req.error);
    };
    tx.oncomplete = function() { resolve(true); };
    tx.onerror = function() { reject(tx.error); };
    tx.onabort = function() { reject(tx.error); };
  });
}

async function load_system_resume()
{
  let database = await db();
  if(!system_resume_store_ready(database))
    return null;
  let transaction = database.transaction('system_resume');
  let store = transaction.objectStore('system_resume');
  let request = store.get(SYSTEM_RESUME_ID);
  return await new Promise((resolve: any, reject: any) => {
    request.onsuccess = function() { resolve(request.result || null); };
    request.onerror = function() { reject(request.error); };
  });
}

const MEDIUM_RUNS_KEEP = 20;

function medium_runs_store_ready(database: any)
{
  return database && database.objectStoreNames && database.objectStoreNames.contains('medium_runs');
}

async function save_medium_run(record: any)
{
  let database = await db();
  if(!medium_runs_store_ready(database))
  {
    console.error('medium_runs store missing — reload after update');
    return false;
  }
  let row = {
    data: record && record.data,
    screenshot: record && record.screenshot ? String(record.screenshot) : '',
    medium_name: record && record.medium_name ? String(record.medium_name) : '',
    created: record && record.created ? record.created : Date.now(),
    media_names: record && record.media_names ? record.media_names : null,
    app_title: record && record.app_title ? String(record.app_title) : '',
    run_duration_ms: record && record.run_duration_ms != null && Number.isFinite(Number(record.run_duration_ms))
      ? Math.max(0, Math.round(Number(record.run_duration_ms)))
      : undefined
  };
  let tx = database.transaction('medium_runs', 'readwrite');
  let store = tx.objectStore('medium_runs');
  let added_id = await new Promise((resolve: any, reject: any) => {
    let req = store.add(row);
    req.onerror = function() {
      console.error('could not write medium run:', req.error);
      reject(req.error);
    };
    req.onsuccess = function() { resolve(req.result); };
  });
  try { await prune_medium_runs(MEDIUM_RUNS_KEEP); } catch (e: any) { console.error(e); }
  return added_id;
}

async function list_medium_runs()
{
  let database = await db();
  if(!medium_runs_store_ready(database))
    return [];
  let transaction = database.transaction('medium_runs');
  let store = transaction.objectStore('medium_runs');
  let rows = await new Promise((resolve: any, reject: any) => {
    let req = store.getAll();
    req.onsuccess = function() { resolve(req.result || []); };
    req.onerror = function() { reject(req.error); };
  });
  rows.sort(function(a: any, b: any) {
    return Number(b.created || 0) - Number(a.created || 0);
  });
  return rows;
}

async function load_medium_run(id: any)
{
  let database = await db();
  if(!medium_runs_store_ready(database) || id == null)
    return null;
  let transaction = database.transaction('medium_runs');
  let store = transaction.objectStore('medium_runs');
  return new Promise((resolve: any, reject: any) => {
    let req = store.get(id);
    req.onsuccess = function() { resolve(req.result || null); };
    req.onerror = function() { reject(req.error); };
  });
}

async function delete_medium_run(id: any)
{
  let database = await db();
  if(!medium_runs_store_ready(database) || id == null)
    return false;
  let tx = database.transaction('medium_runs', 'readwrite');
  let store = tx.objectStore('medium_runs');
  store.delete(id);
  await new Promise((resolve: any, reject: any) => {
    tx.oncomplete = function() { resolve(true); };
    tx.onerror = function() { reject(tx.error); };
    tx.onabort = function() { reject(tx.error); };
  });
  return true;
}

async function prune_medium_runs(keep: any)
{
  let database = await db();
  if(!medium_runs_store_ready(database))
    return;
  let rows = await list_medium_runs();
  let extra = rows.slice(Math.max(0, Number(keep) || 0));
  if(!extra.length)
    return;
  let tx = database.transaction('medium_runs', 'readwrite');
  let store = tx.objectStore('medium_runs');
  for(let i = 0; i < extra.length; i++)
  {
    if(extra[i] && extra[i].id != null)
      store.delete(extra[i].id);
  }
  await new Promise((resolve: any, reject: any) => {
    tx.oncomplete = function() { resolve(true); };
    tx.onerror = function() { reject(tx.error); };
    tx.onabort = function() { reject(tx.error); };
  });
}

function library_items_store_ready(database: any)
{
  return database && database.objectStoreNames && database.objectStoreNames.contains('library_items');
}

async function load_library_item(id: any)
{
  let database = await db();
  if(!library_items_store_ready(database) || !id)
    return null;
  let transaction = database.transaction('library_items');
  let store = transaction.objectStore('library_items');
  let request = store.get(String(id));
  return await new Promise((resolve: any, reject: any) => {
    request.onsuccess = function() { resolve(request.result || null); };
    request.onerror = function() { reject(request.error); };
  });
}

async function save_library_item(record: any)
{
  let database = await db();
  if(!library_items_store_ready(database) || !record || !record.id)
  {
    console.error('library_items store missing — reload after update');
    return false;
  }
  let tx = database.transaction('library_items', 'readwrite');
  let store = tx.objectStore('library_items');
  store.put(record);
  return await new Promise((resolve: any, reject: any) => {
    tx.oncomplete = function() { resolve(true); };
    tx.onerror = function() { reject(tx.error); };
    tx.onabort = function() { reject(tx.error); };
  });
}

async function list_all_snapshots()
{
  let database = await db();
  if(!database.objectStoreNames.contains('snapshots'))
    return [];
  let transaction = database.transaction('snapshots');
  let store = transaction.objectStore('snapshots');
  let request = store.getAll();
  return await new Promise((resolve: any, reject: any) => {
    request.onsuccess = function() { resolve(request.result || []); };
    request.onerror = function() { reject(request.error); };
  });
}


//--- local storage API ---


function local_storage_get(name: any) {
  try{
    return localStorage.getItem(name);
  } 
  catch (e: any) {
    console.error(e.message);
    return null;
  }  
}
function local_storage_set(name: any, value: any) {
  try{
    localStorage.setItem(name,value);
  } 
  catch (e: any) {
    console.error(e.message);
  }  
}
function local_storage_remove(name: any) {
  try{
    localStorage.removeItem(name);
  } 
  catch (e: any) {
    console.error(e.message);
  }  
}




function load_setting(name: any, default_value: any) {
    var value = local_storage_get(name);
    if(value === null)
    {
        return default_value;
    } 
    else
    {
        if(value=='true')
          return true;
        else if(value=='false')
          return false;
        else
          return value;
    }
}

function save_setting(name: any, value: any) {
    if (value!= null) {
      local_storage_set(name, value);
    } else {
      local_storage_remove(name);
    }
}






//-------------- custom buttons

function save_new_empty_group(the_name: any) {
  save_custom_buttons_scope(the_name, []);
}

function save_custom_buttons(the_name: any, the_data: any) {
  var app_specific_data=[];
  var global_data=[];

  for (const button_def_id in the_data)
  {
    var button_def=the_data[button_def_id];
    if(button_def.transient !== undefined && button_def.transient)
    {
      //don't save transient buttons
    }
    else if(button_def.app_scope)
    {
      app_specific_data.push(button_def);
    }
    else
    {
      global_data.push(button_def); 
    }
  }
  save_custom_buttons_scope(the_name, app_specific_data);
  save_custom_buttons_scope('__global_scope__', global_data);
}



async function save_custom_buttons_scope(the_name: any, the_data: any) {
  let the_custom_buttons = {
    title: the_name,
    data: the_data 
  };

  let tx_apps = (await db()).transaction('apps', 'readwrite');
  let req_apps = tx_apps.objectStore('apps').put({title: the_name});
  req_apps.onsuccess= function(e: any){ 
        console.log("wrote app with id="+e.target.result)        
  };


  let tx = (await db()).transaction('custom_buttons', 'readwrite');
  tx.oncomplete = function() {
    console.log("Transaction is complete");
  };
  tx.onabort = function() {
    console.log("Transaction is aborted");
  };
 
  try {
    let req = tx.objectStore('custom_buttons').put(the_custom_buttons);
    req.onsuccess= function(e: any){ 
        console.log("wrote custom_buttons with id="+e.target.result)        
    };
    req.onerror = function(e: any){ 
        console.error("could not write custom_buttons: ",  req.error) 
    };
  } catch (err: any) {
      throw err;
  }
}



var buttons_from_mixed_scopes = null;
function get_custom_buttons(the_app_title: any, callback_fn: any)
{
  get_custom_buttons_app_scope(the_app_title, 
    function(the_buttons: any) {
      buttons_from_mixed_scopes = the_buttons;

      //add globals
      get_custom_buttons_app_scope('__global_scope__', 
          function(the_global_buttons: any) {

              var last_id_in_appscope= buttons_from_mixed_scopes.data.length-1;
              for (const gb_id in the_global_buttons.data)
              {
                var gb = the_global_buttons.data[gb_id];
                last_id_in_appscope++;
                gb.id=last_id_in_appscope;
                buttons_from_mixed_scopes.data.push(gb);                                
              }
              callback_fn(buttons_from_mixed_scopes.data);
          }
        );
      }
    );
}


async function get_custom_buttons_app_scope(the_app_title: any, callback_fn: any)
{
//  if(_db === undefined)
//    return;
  try
  {
    let transaction = (await db()).transaction("custom_buttons"); 
    let custom_buttons = transaction.objectStore("custom_buttons");

    let request = custom_buttons.get(the_app_title);

    request.onsuccess = function() {
        if(request.result !== undefined)
        {
          for (const button_id in request.result.data)
          {
            var action_button = request.result.data[button_id];
            if(action_button.app_scope === undefined)
            {
              action_button.app_scope= true;
            }
            if(action_button.lang === undefined)
            {
              //migration of js: prefix to lang property, can be removed in a later version ... 
              if(action_button.script.startsWith("js:"))
              {
                action_button.script = action_button.script.substring(3);
                action_button.lang = "javascript";
              }
              else
              {
                action_button.lang = "actionscript";
              }
            }
          }

          callback_fn(request.result);
        }
        else
        {
          let empty_custom_buttons = {
              title: the_app_title,
              data: [] 
            };

          callback_fn(empty_custom_buttons);
        }
    };
  }
  catch (e: any)
  {
    console.error(e.message);
    let empty_custom_buttons = {
              title: the_app_title,
              data: [] 
            };
    callback_fn(empty_custom_buttons);
  }
}

async function get_stored_groups(callback_fn: any)
{
  let transaction = (await db()).transaction("custom_buttons"); // readonly
  let custom_buttons = transaction.objectStore("custom_buttons");

  let request = custom_buttons.getAllKeys();

  request.onsuccess = function() {
      if (request.result !== undefined) {
          callback_fn(request.result);
      } else {
          console.log("No titles found");
      }
  };    
}
function stored_groups() {
  return new Promise((resolve: any, reject: any) => {
    get_stored_groups((result: any) => {
        resolve(result);
    });
  });
}

async function delete_button_group(key: any)
{
  let tx_apps = (await db()).transaction("custom_buttons", 'readwrite'); 
  let custom_buttons = tx_apps.objectStore("custom_buttons");
  custom_buttons.delete(key);
}


//--- uploaded media file library (IndexedDB; binaries stay out of localStorage) ---

function media_files_store_ready(database: any)
{
  return database && database.objectStoreNames && database.objectStoreNames.contains('media_files');
}

function media_bytes_as_u8(the_data: any)
{
  if(!the_data) return new Uint8Array(0);
  if(the_data instanceof Uint8Array) return the_data;
  if(the_data instanceof ArrayBuffer) return new Uint8Array(the_data);
  if(ArrayBuffer.isView(the_data)) return new Uint8Array(the_data.buffer, the_data.byteOffset, the_data.byteLength);
  return new Uint8Array(the_data);
}

async function hash_media_bytes(the_data: any)
{
  var bytes = media_bytes_as_u8(the_data);
  if(!bytes.byteLength || !(globalThis.crypto && crypto.subtle && crypto.subtle.digest))
  {
    return null;
  }
  var digest = await crypto.subtle.digest('SHA-256', bytes);
  var view = new Uint8Array(digest);
  var hex = '';
  for(var i=0; i<view.length; i++)
  {
    hex += view[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/** Find an existing media row by exact file name (newest lastUsed wins). */
async function find_media_file_by_name(the_name: any)
{
  if(!the_name) return null;
  let transaction = (await db()).transaction('media_files');
  let store = transaction.objectStore('media_files');
  let index = store.index('name');
  let request = index.getAll(the_name);
  return await new Promise((resolve: any, reject: any) => {
    request.onsuccess = function() {
      let rows = request.result || [];
      if(rows.length === 0)
      {
        resolve(null);
        return;
      }
      rows.sort(function(a: any, b: any){
        return (Number(b.lastUsed) || 0) - (Number(a.lastUsed) || 0);
      });
      resolve(rows[0]);
    };
    request.onerror = function() { reject(request.error); };
  });
}

/** Find an existing media row by content hash (newest lastUsed wins). */
async function find_media_file_by_hash(the_hash: any)
{
  if(!the_hash) return null;
  let database = await db();
  if(!media_files_store_ready(database)) return null;
  let transaction = database.transaction('media_files');
  let store = transaction.objectStore('media_files');
  if(!store.indexNames.contains('contentHash')) return null;
  let index = store.index('contentHash');
  let request = index.getAll(the_hash);
  return await new Promise((resolve: any, reject: any) => {
    request.onsuccess = function() {
      let rows = request.result || [];
      if(rows.length === 0)
      {
        resolve(null);
        return;
      }
      rows.sort(function(a: any, b: any){
        return (Number(b.lastUsed) || 0) - (Number(a.lastUsed) || 0);
      });
      resolve(rows[0]);
    };
    request.onerror = function() { reject(request.error); };
  });
}

/**
 * Persist a media upload. Content-hash dedupe replaces the prior blob when the
 * bytes match; otherwise same name still replaces. Keeps original uploaded
 * timestamp and bumps lastUsed (and lastRun when mark_run). Returns id.
 */
async function save_media_file(the_name: any, the_data: any, mark_run: any = false)
{
  let database = await db();
  if(!media_files_store_ready(database))
  {
    console.error('media_files store missing — reload after SW/ui update');
    return null;
  }
  let now = Date.now();
  let content_hash: any = null;
  try {
    content_hash = await hash_media_bytes(the_data);
  } catch (e: any) {
    console.error(e);
  }
  let existing: any = null;
  try {
    if(content_hash) existing = await find_media_file_by_hash(content_hash);
    if(!existing) existing = await find_media_file_by_name(the_name);
  } catch (e: any) {
    console.error(e);
  }

  let record: any = {
    name: the_name,
    data: the_data,
    contentHash: content_hash || (existing && existing.contentHash) || null,
    uploaded: existing && existing.uploaded ? existing.uploaded : now,
    lastUsed: now,
    lastRun: mark_run ? now : (existing && existing.lastRun ? existing.lastRun : 0),
    size: the_data && the_data.byteLength != null ? the_data.byteLength : (the_data && the_data.length) || 0
  };
  if(existing && existing.id != null)
  {
    record.id = existing.id;
  }

  let tx = database.transaction('media_files', 'readwrite');
  let store = tx.objectStore('media_files');
  return await new Promise((resolve: any, reject: any) => {
    let req = store.put(record);
    req.onsuccess = function(e: any) {
      console.log('wrote media file id=' + e.target.result);
      resolve(e.target.result);
    };
    req.onerror = function() {
      console.error('could not write media file:', req.error);
      reject(req.error);
    };
  });
}

async function list_media_files()
{
  let database = await db();
  if(!media_files_store_ready(database))
  {
    return [];
  }
  let transaction = database.transaction('media_files');
  let store = transaction.objectStore('media_files');
  let request = store.getAll();
  let rows: any = await new Promise((resolve: any, reject: any) => {
    request.onsuccess = function() { resolve(request.result || []); };
    request.onerror = function() { reject(request.error); };
  });
  rows.sort(function(a: any, b: any){
    var ta = Number(a && a.lastUsed) || 0;
    var tb = Number(b && b.lastUsed) || 0;
    if(tb !== ta) return tb - ta;
    return (Number(b && b.uploaded) || 0) - (Number(a && a.uploaded) || 0);
  });
  return rows;
}

async function get_media_file_per_id(the_id: any)
{
  let transaction = (await db()).transaction('media_files');
  let store = transaction.objectStore('media_files');
  let request = store.get(parseInt(the_id, 10));
  return await new Promise((resolve: any, reject: any) => {
    request.onsuccess = function() { resolve(request.result); };
    request.onerror = function() { reject(request.error); };
  });
}

async function touch_media_file(the_id: any, mark_run: any = false)
{
  let record: any = await get_media_file_per_id(the_id);
  if(!record) return null;
  var now = Date.now();
  record.lastUsed = now;
  if(mark_run) record.lastRun = now;
  let tx = (await db()).transaction('media_files', 'readwrite');
  let store = tx.objectStore('media_files');
  return await new Promise((resolve: any, reject: any) => {
    let req = store.put(record);
    req.onsuccess = function() { resolve(record); };
    req.onerror = function() { reject(req.error); };
  });
}

async function delete_media_file_per_id(the_id: any)
{
  let tx = (await db()).transaction('media_files', 'readwrite');
  let store = tx.objectStore('media_files');
  return await new Promise((resolve: any, reject: any) => {
    let req = store.delete(parseInt(the_id, 10));
    req.onsuccess = function() { resolve(true); };
    req.onerror = function() { reject(req.error); };
  });
}