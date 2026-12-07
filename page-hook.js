(function() {
  "use strict";
  const proto = HTMLCanvasElement.prototype;
  const orig = proto.getContext;
  proto.getContext = function(type, attrs) {
    if (typeof type === "string" && /webgl/i.test(type)) {
      attrs = Object.assign({}, attrs || {}, {
        preserveDrawingBuffer: true
      });
    }
    return orig.call(this, type, attrs);
  };
})();
