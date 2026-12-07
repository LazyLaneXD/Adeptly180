/* AdeptCode preview assembler — builds the standalone HTML document (HTML + CSS + JS)
   that the preview iframe loads, including a console/error hook that posts output
   back to the editor. Plain script so it can also be unit-tested in Node. */
(function () {
  'use strict';

  function hookScript(jsOffset) {
    return [
      '<script>',
      '(function(){',
      '  function F(v){if(typeof v==="string")return v;if(v instanceof Error)return v.stack||String(v);if(v===undefined)return"undefined";try{var s=JSON.stringify(v,function(k,x){if(typeof x==="bigint")return String(x)+"n";if(x instanceof Error)return x.message;return x;},2);return s===undefined?String(v):s}catch(e){return String(v)}}',
      '  function S(l,a){parent.postMessage({__adept:1,kind:"line",level:l,text:Array.prototype.map.call(a,F).join(" ")},"*")}',
      '  ["log","info","debug"].forEach(function(k){console[k]=function(){S("log",arguments)}});',
      '  console.warn=function(){S("warn",arguments)};console.error=function(){S("error",arguments)};',
      '  window.addEventListener("error",function(ev){var l=ev.lineno?Math.max(1,ev.lineno-(' + jsOffset + ')):0;S("error",[String(ev.message||"Error")+(l?" (line "+l+")":"")])});',
      '  window.addEventListener("unhandledrejection",function(ev){S("error",["Unhandled promise rejection: "+F(ev.reason)])});',
      '  window.addEventListener("load",function(){setTimeout(function(){parent.postMessage({__adept:1,kind:"done"},"*")},0)});',
      '})();',
      '</script>',
    ].join('\n');
  }

  // Escapes keep user markup from breaking out of the wrapping <style>/<script> tags.
  function buildPreviewDoc(html, css, js) {
    const safeCss = String(css == null ? '' : css).replace(/<\/style/gi, '<\\/style');
    const safeJs = String(js == null ? '' : js).replace(/<\/script/gi, '<\\/script');
    const head = '<!doctype html>\n<meta charset="utf-8">\n<style>\n' + safeCss + '\n</style>\n' + String(html == null ? '' : html) + '\n';
    // The hook embeds the offset of the user's first JS line so error line numbers
    // can be translated back; the hook's line count never changes, so two passes are exact.
    const jsOffset = (head + hookScript(0) + '\n<script>\n').split('\n').length - 1;
    const prefix = head + hookScript(jsOffset) + '\n<script>\n';
    return { doc: prefix + safeJs + '\n</script>', jsOffset };
  }

  // Parse-only document for "Find error": the inert if(false) wrapper means a
  // syntax error still fires the error hook, but valid code never executes.
  function buildCheckDoc(js) {
    const safeJs = String(js == null ? '' : js).replace(/<\/script/gi, '<\\/script');
    const head = '<!doctype html>\n<meta charset="utf-8">\n';
    const tail = '\n<script>\nif(false){\n';
    const jsOffset = (head + hookScript(0) + tail).split('\n').length - 1;
    return head + hookScript(jsOffset) + tail + safeJs + '\n}\n</script>';
  }

  const root = typeof window !== 'undefined' ? window : globalThis;
  root.buildPreviewDoc = buildPreviewDoc;
  root.buildCheckDoc = buildCheckDoc;
})();
