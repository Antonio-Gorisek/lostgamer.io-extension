var LGX_OPTIONS = [ {
  key: "blur",
  label: "Blurred image",
  title: "The image stays blurred for the whole round."
}, {
  key: "grayscale",
  label: "Black & white",
  title: "No colors, so terrain is harder to recognise."
}, {
  key: "tunnel",
  label: "Tunnel vision",
  title: "Only a circle in the middle of the screen is visible."
}, {
  key: "noCompass",
  label: "No compass",
  title: "Hides the compass at the top of the screen."
}, {
  key: "flash",
  label: "Flash",
  title: "The image is visible only for a few seconds, then goes black."
}, {
  key: "mirror",
  label: "Mirrored",
  title: "The image is mirrored left-right."
}, {
  key: "upsideDown",
  label: "Upside down",
  title: "The image is flipped upside down (top and bottom swapped)."
}, {
  key: "shuffle",
  label: "Shuffled",
  title: "The image is cut into squares that swap places randomly each round."
}, {
  key: "pixelate",
  label: "Pixelated",
  title: "The image is shown as big blocky pixels."
}, {
  key: "rotate",
  label: "Rotating",
  title: "The image slowly spins around."
}, {
  key: "colorShift",
  label: "Color shift",
  title: "All colors are swapped to wrong ones (a new mix every round)."
} ];

var LGX_DEFAULTS = {
  blur: false,
  grayscale: false,
  tunnel: false,
  noCompass: false,
  flash: false,
  mirror: false,
  upsideDown: false,
  shuffle: false,
  pixelate: false,
  rotate: false,
  colorShift: false,
  blurSeconds: 0,
  blurPercent: 50,
  flashSeconds: 5,
  shuffleGrid: 4,
  pixelSize: 12,
  rotateSpeed: 10,
  tunnelSize: 17
};

var LGX_NUM_FIELDS = {
  flash: {
    key: "flashSeconds",
    min: .01,
    max: 60,
    decimals: 2,
    log: true,
    step: .5,
    unit: "s",
    title: "How many seconds the image is visible (0.01 - 60)"
  },
  tunnel: {
    key: "tunnelSize",
    min: 5,
    max: 50,
    decimals: 0,
    step: 1,
    unit: "%",
    title: "Size of the visible circle (5 - 50 % of the screen height)"
  },
  blur: {
    key: "blurPercent",
    min: 1,
    max: 100,
    decimals: 0,
    step: 5,
    unit: "%",
    title: "Blur strength (1 - 100 %)"
  },
  shuffle: {
    key: "shuffleGrid",
    min: 2,
    max: 10,
    decimals: 0,
    step: 1,
    unit: "per side",
    title: "How many squares per side (2 - 10)"
  },
  pixelate: {
    key: "pixelSize",
    min: 2,
    max: 20,
    decimals: 0,
    step: 1,
    unit: "px",
    title: "Pixel size (2 - 20 px)"
  },
  rotate: {
    key: "rotateSpeed",
    min: 1,
    max: 180,
    decimals: 0,
    step: 5,
    unit: "°/s",
    title: "Spin speed in degrees per second (1 - 180)"
  }
};

var LGX_SUB_FIELDS = {};

function lgxClampField(f, v) {
  v = Number(String(v).replace(",", "."));
  if (!isFinite(v)) return LGX_DEFAULTS[f.key];
  var m = Math.pow(10, f.decimals);
  return Math.min(f.max, Math.max(f.min, Math.round(v * m) / m));
}

function lgxBlurPx(percent) {
  var p = Number(percent);
  if (!isFinite(p)) p = 50;
  return Math.min(100, Math.max(1, p)) * .6;
}
