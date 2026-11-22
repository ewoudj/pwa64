// @ts-nocheck
/** Classic vc64web host script — migrate off @ts-nocheck incrementally. */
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


function initDB() {  
  window.addEventListener('unhandledrejection', function(event: any) {
    alert("Error: " + event.reason.message);
  });

  
  let openReq =  indexedDB.open('vc64db', 5);

  openReq.onupgradeneeded = function (event: any){
      let _db = openReq.result;
      switch (event.oldVersion) {
          case 0:
              //no db
              break;
          default:
              break;
      }
      if(!_db.objectStoreNames.contains('snapshots'))
      {
         var snapshot_store=_db.createObjectStore('snapshots', {keyPath: 'id', autoIncrement: true});
         snapshot_store.createIndex("title", "title", { unique: false });
      }
      if(!_db.objectStoreNames.contains('apps'))
      {
         var apps_store=_db.createObjectStore('apps', {keyPath: 'title'}); 
      }

      //db.deleteObjectStore('custom_buttons');
      if(!_db.objectStoreNames.contains('custom_buttons'))
      {
         //alert("create two local object stores");
         var custom_buttons_store=_db.createObjectStore('custom_buttons', {keyPath: 'title'});
      }

      if(!_db.objectStoreNames.contains('media_files'))
      {
         var media_store=_db.createObjectStore('media_files', {keyPath: 'id', autoIncrement: true});
         media_store.createIndex("name", "name", { unique: false });
         media_store.createIndex("lastUsed", "lastUsed", { unique: false });
      }

  };
  openReq.onerror = function() { 
    console.error("Error", openReq.error);
    _db_wait_counter=1600; //flag this wait as unsuccessful 
    /*alert('error while open db: '+openReq.error);*/
  }
  openReq.onsuccess = function() {
      _db=openReq.result;
  }  
}


async function save_snapshot(the_name: any, the_data: any) {
  //beim laden in die drop zone den Titel merken
  //dann beim take snapshot, den titel automatisch mitgeben
  //im Snapshotbrowser jeden titel als eigene row darstellen
  //erste row autosnapshot, danach kommen die Titel
  //extra user snapshot ist dann unnötig
  let the_snapshot = {
    title: the_name,
    data: the_data,
    created: Date.now()
  };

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
      alert("Such snapshot exists already");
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

/**
 * Persist a Load-file upload. Same name replaces the prior blob, keeps original
 * uploaded timestamp, and bumps lastUsed. Returns the stored record id.
 */
async function save_media_file(the_name: any, the_data: any)
{
  let database = await db();
  if(!media_files_store_ready(database))
  {
    console.error('media_files store missing — reload after SW/ui update');
    return null;
  }
  let now = Date.now();
  let existing: any = null;
  try {
    existing = await find_media_file_by_name(the_name);
  } catch (e: any) {
    console.error(e);
  }

  let record: any = {
    name: the_name,
    data: the_data,
    uploaded: existing && existing.uploaded ? existing.uploaded : now,
    lastUsed: now,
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

async function touch_media_file(the_id: any)
{
  let record: any = await get_media_file_per_id(the_id);
  if(!record) return null;
  record.lastUsed = Date.now();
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