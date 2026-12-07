chrome.storage.sync.get(LGX_DEFAULTS, (s) => {
  const box = document.getElementById("opts");
  for (const opt of LGX_OPTIONS) {
    const label = document.createElement("label");
    label.className = "opt";
    label.title = opt.title;
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = !!s[opt.key];
    cb.addEventListener("change", () => chrome.storage.sync.set({ [opt.key]: cb.checked }));
    label.append(cb, document.createTextNode(opt.label));
    box.appendChild(label);
  }
  for (const f of Object.values(LGX_NUM_FIELDS)) {
    const inp = document.getElementById(f.key);
    inp.value = String(s[f.key]);
    const commit = (v) => {
      v = lgxClampField(f, v);
      inp.value = String(v);
      chrome.storage.sync.set({ [f.key]: v });
    };
    inp.addEventListener("change", () => commit(inp.value));
  }
  for (const id of ["blurSeconds"]) {
    const sel = document.getElementById(id);
    sel.value = String(s[id]);
    sel.addEventListener("change", () => chrome.storage.sync.set({ [id]: Number(sel.value) }));
  }
});
