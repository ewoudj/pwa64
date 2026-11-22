// @ts-nocheck
/** Classic vc64web host script — migrate off @ts-nocheck incrementally. */
      // Always dark: ignore URL/localStorage light overrides that used to flip theme.
      document.body.setAttribute('data-theme', 'dark');

      is_inside_scrollable=(e: any)=>{
        let inside_modal=false;
        let el=e.target; 
        while(el != document.body)
        {
          if(
            el.id == 'virtual_keyboard'||
            (
              el.classList !== undefined && 
              (
                  el.classList.contains("modal-dialog")
                ||el.classList.contains("modal-header")
                ||el.classList.contains("modal-body")
                ||el.classList.contains("modal-content")
                ||el.classList.contains("modal-footer")
                ||el.classList.contains("modal")
                ||el.id == "output"
              )
            )
          )
          {
            inside_modal=true;
            break;
          }
          el=el.parentNode;
        }
        return inside_modal;
      }

      //prevent backgroundscroll
      document.body.addEventListener('touchmove',function(e: any){
        if(!is_inside_scrollable(e))
        {//prevent scrolling except on modals and vbk
          e.preventDefault();
        }
      },{ capture:false ,passive: false });

      var Module: Vc64Module = {
        preRun: [function () {ENV.SDL_EMSCRIPTEN_KEYBOARD_ELEMENT = "#canvas";}],
        postRun: [InitWrappers],
        print: (function() {
          var outputElement = document.getElementById('output');
          if (outputElement) outputElement.value = ''; // clear browser cache
          return async function(text: any) {
            console.log(text);

            if(typeof live_debug_output == 'undefined') 
              return;
            if(!live_debug_output)
              return;
            if (arguments.length > 1) text = Array.prototype.slice.call(arguments).join(' ');
            //setTimeout((text) => 
            //{
              // These replacements are necessary if you render to raw HTML
              //text = text.replace(/&/g, "&amp;");
              //text = text.replace(/</g, "&lt;");
              //text = text.replace(/>/g, "&gt;");
              //text = text.replace('\n', '<br>', 'g');
              if (outputElement) {
                outputElement.innerHTML += text +'<br>';
                //outputElement.value += text + '\n';
                //outputElement.scrollTop = outputElement.scrollHeight; // focus on bottom
              }              
            //}, 0);
          };
        })(),
        printErr: function(text: any) {
          if (arguments.length > 1) text = Array.prototype.slice.call(arguments).join(' ');
          console.error(text);
        },
        canvas: (function() {
          var canvas = document.getElementById('canvas');

          // As a default initial behavior, pop up an alert when webgl context is lost. To make your
          // application robust, you may want to override this behavior before shipping!
          // See http://www.khronos.org/registry/webgl/specs/latest/1.0/#5.15.2
          canvas.addEventListener("webglcontextlost", function(e: any) { alert('WebGL context lost. You will need to reload the page.'); e.preventDefault(); }, false);

          return canvas;
        })(),
        // Silent load: no boot spinner / "Downloading..." overlay.
        setStatus: function(_text: any) {},
        totalDependencies: 0,
        monitorRunDependencies: function(left: any) {
          this.totalDependencies = Math.max(this.totalDependencies, left);
        }
      };
      window.onerror = function(msg: any, url: any, lineNo: any, columnNo: any, error: any) {
        if(msg.startsWith('Uncaught ')){
          _wasm_print_error( JSON.stringify(error));
        }
        var message = [
          'Error-Message: ' + msg,
          'URL: ' + url,
          'Line: ' + lineNo,
          'Column: ' + columnNo,
          'Error object: ' + JSON.stringify(error)
        ].join('\n');
        //alert(message + " -- go to settings open live debug console ...");
        document.getElementById('output').value += "\n"+ message + "\n";

        Module.setStatus = function(text: any) {
          if (text) Module.printErr('[post-exception status] ' + text);
        };
      };




      if('serviceWorker' in navigator){        
        navigator.serviceWorker.register('sw.js')
          .then((reg: any) => {
            console.log('service worker registered')
          })
          .catch((err: any) => console.log('service worker not registered', err));
      }

      var db;    
      //ready function
      $(function () {
        $('[data-toggle="popover"]').popover();
        //$('[data-toggle="tooltip"]').tooltip();
        $("body").tooltip({selector: '[data-toggle="tooltip"]'});
      });
