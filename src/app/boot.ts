// @ts-nocheck
/** Classic host script — migrate off @ts-nocheck incrementally. */
      // Always dark: ignore URL/localStorage light overrides that used to flip theme.
      document.body.setAttribute('data-theme', 'dark');

      is_inside_scrollable=(e: any)=>{
        let inside_modal=false;
        let el=e.target;
        // Range thumbs + open picker must keep their touch sequences (iOS).
        if(el && (el as any).tagName === 'INPUT' && ((el as any).type || '').toLowerCase() === 'range')
          return true;
        if(el && (el as any).closest)
        {
          if((el as any).closest('#sd-dropdown-shim, .dropdown-menu.sd-dropdown-menu-centered, .sd-slider-wrap'))
            return true;
          // Touch joystick owns the stream on #div_canvas (incl. over #canvas).
          // Whitelist so body touchmove preventDefault does not fight stick moves.
          if(document.body.classList.contains('touch-joystick-on') &&
             (el as any).closest('#div_canvas, #canvas'))
            return true;
        }
        while(el && el != document.body)
        {
          if(
            el.id == 'virtual_keyboard'||
            el.id == 'navbar'||
            el.id == 'output'||
            el.id == 'div_drive_select'||
            el.id == 'sd-dropdown-shim'||
            (
              el.classList !== undefined && 
              (
                  el.classList.contains("modal-dialog")
                ||el.classList.contains("modal-header")
                ||el.classList.contains("modal-body")
                ||el.classList.contains("modal-content")
                ||el.classList.contains("modal-footer")
                ||el.classList.contains("modal")
                ||el.classList.contains("sd-content")
                ||el.classList.contains("sd-sidebar")
                ||el.classList.contains("sd-dropdown-menu-body")
                ||el.classList.contains("sd-dropdown-menu-centered")
                ||el.classList.contains("sd-slider-wrap")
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
        {//prevent scrolling except on modals, vbk, and settings panel scrollers
          e.preventDefault();
        }
      },{ capture:false ,passive: false });

      var Module: EmuModule = {
        preRun: [function () {ENV.SDL_EMSCRIPTEN_KEYBOARD_ELEMENT = "#canvas";}],
        postRun: [InitWrappers],
        print: function(text: any) {
          if (arguments.length > 1) text = Array.prototype.slice.call(arguments).join(' ');
          console.log(text);
        },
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
        console.error(message);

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
        // Tooltips disabled — native/Bootstrap tips overlap and add nothing.
      });
