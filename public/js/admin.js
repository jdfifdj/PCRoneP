/* PCR ARCHIVE — 管理后台交互 */
(function () {
  'use strict';

  var side = document.getElementById('admin-side');
  var toggle = document.querySelector('[data-menu-toggle]');
  var overlay = document.querySelector('[data-menu-close]');
  var menuOpen = false;

  function setMenu(open) {
    menuOpen = open;
    if (side) side.classList.toggle('is-open', open);
    if (overlay) overlay.classList.toggle('is-open', open);
    if (toggle) toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  if (toggle) toggle.addEventListener('click', function () { setMenu(!menuOpen); });
  if (overlay) overlay.addEventListener('click', function () { setMenu(false); });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && menuOpen) setMenu(false);
  });

  document.addEventListener('submit', function (event) {
    var form = event.target;
    if (!form.matches || !form.matches('form[data-confirm]')) return;
    if (!window.confirm(form.getAttribute('data-confirm'))) event.preventDefault();
  });

  function readDataURL(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(new Error('读取文件失败')); };
      reader.readAsDataURL(file);
    });
  }

  document.querySelectorAll('input[type="file"][data-upload-target]').forEach(function (input) {
    input.addEventListener('change', async function () {
      var file = input.files && input.files[0];
      if (!file) return;

      var wrapper = input.closest('.admin-imagefield');
      var target = wrapper && wrapper.querySelector('[data-image-input]');
      var preview = wrapper && wrapper.querySelector('[data-image-preview]');
      var status = wrapper && wrapper.querySelector('[data-upload-status]');

      function showStatus(message, kind) {
        if (!status) return;
        status.textContent = message;
        status.className = 'admin-upload__status' + (kind ? ' is-' + kind : '');
      }

      if (!target) {
        showStatus('未找到图片路径输入框', 'error');
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        showStatus('图片不能超过 10MB', 'error');
        input.value = '';
        return;
      }

      showStatus('上传中…');
      try {
        var data = await readDataURL(file);
        var response = await fetch('/admin/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            target: input.getAttribute('data-upload-target'),
            subdir: input.getAttribute('data-upload-folder') || '',
            filename: file.name,
            data: data
          })
        });
        var result = await response.json().catch(function () { return {}; });
        if (!response.ok) throw new Error(result.error || '上传失败');

        target.value = result.path;
        if (preview) {
          preview.src = result.path;
          preview.hidden = false;
        }
        showStatus('已上传', 'ok');
      } catch (error) {
        showStatus(error.message || '上传失败', 'error');
      } finally {
        input.value = '';
      }
    });
  });

  document.querySelectorAll('[data-image-input]').forEach(function (input) {
    input.addEventListener('change', function () {
      var wrapper = input.closest('.admin-imagefield');
      var preview = wrapper && wrapper.querySelector('[data-image-preview]');
      if (!preview) return;
      if (input.value.trim()) {
        preview.src = input.value.trim();
        preview.hidden = false;
      } else {
        preview.hidden = true;
      }
    });
  });

  /* 阶段作业图：多选批量上传，全部完成后自动提交到该阶段 */
  document.querySelectorAll('[data-batch-upload]').forEach(function (input) {
    input.addEventListener('change', async function () {
      var files = Array.prototype.slice.call(input.files || []);
      if (!files.length) return;

      var batch = input.closest('.admin-batch');
      var status = batch && batch.querySelector('[data-batch-status]');
      var list = batch && batch.querySelector('[data-batch-list]');
      var form = batch && batch.querySelector('[data-batch-form]');
      var hidden = batch && batch.querySelector('[data-batch-input]');
      var target = input.getAttribute('data-batch-target') || 'clan';
      var ok = [];
      var failed = [];

      if (!status || !form || !hidden) return;

      function setStatus(message, kind) {
        status.textContent = message;
        status.className = 'admin-upload__status' + (kind ? ' is-' + kind : '');
      }

      function addItem(file, message, isFail) {
        if (!list) return;
        var item = document.createElement('span');
        item.className = 'admin-batch__item' + (isFail ? ' is-fail' : '');
        item.textContent = file.name + ' · ' + message;
        item.title = file.name + ' · ' + message;
        list.appendChild(item);
      }

      if (list) list.innerHTML = '';
      input.disabled = true;

      for (var i = 0; i < files.length; i += 1) {
        var file = files[i];
        setStatus('上传中 ' + (i + 1) + '/' + files.length + '：' + file.name);

        if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
          failed.push(file.name);
          addItem(file, '格式不支持', true);
          continue;
        }
        if (file.size > 10 * 1024 * 1024) {
          failed.push(file.name);
          addItem(file, '超过 10MB', true);
          continue;
        }

        try {
          var data = await readDataURL(file);
          var response = await fetch('/admin/upload', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              target: target,
              subdir: input.getAttribute('data-upload-folder') || '',
              filename: file.name,
              data: data
            })
          });
          var result = await response.json().catch(function () { return {}; });
          if (!response.ok) throw new Error(result.error || '上传失败');
          ok.push(result.path);
          addItem(file, '已上传');
        } catch (error) {
          failed.push(file.name);
          addItem(file, error.message || '上传失败', true);
        }
      }

      input.disabled = false;
      input.value = '';

      if (!ok.length) {
        setStatus('上传失败：' + (failed.length ? failed.length + ' 张图片均未成功' : '没有可用图片'), 'error');
        return;
      }

      setStatus('已上传 ' + ok.length + ' 张' + (failed.length ? '，失败 ' + failed.length + ' 张' : ''), 'ok');
      hidden.value = ok.join('\n');
      if (failed.length) {
        if (!window.confirm('有 ' + failed.length + ' 张上传失败，是否先添加已成功的 ' + ok.length + ' 张？')) return;
      }
      form.submit();
    });
  });

  /* 建议富文本：加粗 / 下划线 / 中划线 / 颜色，提交前序列化成受控 HTML */
  function normalizeColor(value) {
    if (!value) return '';
    var color = String(value).trim();
    if (/^#[0-9a-f]{3}$/i.test(color) || /^#[0-9a-f]{6}$/i.test(color)) return color.toLowerCase();
    var match = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(color);
    if (!match) return '';
    var parts = [Number(match[1]), Number(match[2]), Number(match[3])];
    for (var i = 0; i < parts.length; i += 1) {
      if (parts[i] > 255) return '';
    }
    return '#' + parts.map(function (part) {
      var hex = part.toString(16);
      return hex.length < 2 ? '0' + hex : hex;
    }).join('');
  }

  function escapeText(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function wrapFor(node) {
    var tag = node.tagName.toLowerCase();
    var opens = [];
    var closes = [];
    function push(open, close) {
      opens.push(open);
      closes.unshift(close);
    }

    if (tag === 'b' || tag === 'strong') push('<strong>', '</strong>');
    else if (tag === 'u') push('<u>', '</u>');
    else if (tag === 's' || tag === 'strike' || tag === 'del') push('<s>', '</s>');
    else if (tag === 'span' || tag === 'font') {
      var style = node.style || {};
      var color = tag === 'font' ? normalizeColor(node.getAttribute('color')) : normalizeColor(style.color);
      if (color) push('<span style="color:' + color + '">', '</span>');
      var weight = String(style.fontWeight || '');
      if (weight === 'bold' || weight === 'bolder' || Number(weight) >= 600) push('<strong>', '</strong>');
      var decoration = String(style.textDecorationLine || style.textDecoration || '');
      if (/underline/.test(decoration)) push('<u>', '</u>');
      if (/line-through/.test(decoration)) push('<s>', '</s>');
    }

    return { open: opens.join(''), close: closes.join('') };
  }

  function serializeEditor(root) {
    var out = '';
    function walk(node) {
      if (node.nodeType === 3) {
        out += escapeText(node.nodeValue);
        return;
      }
      if (node.nodeType !== 1) return;

      var tag = node.tagName.toLowerCase();
      if (tag === 'br') {
        out += '<br>';
        return;
      }
      if (tag === 'div' || tag === 'p') {
        if (out && !/<br>$/.test(out)) out += '<br>';
        for (var i = 0; i < node.childNodes.length; i += 1) walk(node.childNodes[i]);
        return;
      }

      var wrap = wrapFor(node);
      out += wrap.open;
      for (var j = 0; j < node.childNodes.length; j += 1) walk(node.childNodes[j]);
      out += wrap.close;
    }

    walk(root);
    return out
      .replace(/(<br>){3,}/g, '<br><br>')
      .replace(/^(<br>)+/, '')
      .replace(/(<br>)+$/, '');
  }

  document.querySelectorAll('[data-richtext]').forEach(function (editor) {
    var wrap = editor.closest('[data-richtext-wrap]');
    if (!wrap) return;
    var input = wrap.querySelector('[data-richtext-input]');
    var form = editor.closest('form');
    var savedRange = null;

    function sync() {
      if (input) input.value = serializeEditor(editor);
    }

    function restore() {
      editor.focus();
      if (!savedRange) return;
      var selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(savedRange);
    }

    function applyColor(value) {
      var color = normalizeColor(value);
      if (!color) return;
      restore();
      try { document.execCommand('styleWithCSS', false, false); } catch (error) { /* 忽略 */ }
      document.execCommand('foreColor', false, color);
      sync();
    }

    if (form) form.addEventListener('submit', sync);
    editor.addEventListener('input', sync);

    document.addEventListener('selectionchange', function () {
      var selection = window.getSelection();
      if (!selection || !selection.rangeCount) return;
      var range = selection.getRangeAt(0);
      if (editor.contains(range.commonAncestorContainer)) savedRange = range.cloneRange();
    });

    wrap.querySelectorAll('[data-rt-cmd]').forEach(function (button) {
      button.addEventListener('mousedown', function (event) { event.preventDefault(); });
      button.addEventListener('click', function () {
        restore();
        try { document.execCommand('styleWithCSS', false, false); } catch (error) { /* 忽略 */ }
        document.execCommand(button.getAttribute('data-rt-cmd'), false);
        sync();
      });
    });

    wrap.querySelectorAll('[data-rt-color]').forEach(function (button) {
      button.addEventListener('mousedown', function (event) { event.preventDefault(); });
      button.addEventListener('click', function () {
        applyColor(button.getAttribute('data-rt-color'));
      });
    });

    var picker = wrap.querySelector('[data-rt-color-input]');
    if (picker) {
      picker.addEventListener('input', function () { applyColor(picker.value); });
    }

    editor.addEventListener('paste', function (event) {
      event.preventDefault();
      var clipboard = event.clipboardData || window.clipboardData;
      var text = clipboard ? clipboard.getData('text/plain') : '';
      document.execCommand('insertText', false, text);
      sync();
    });

    sync();
  });

  document.addEventListener('error', function (event) {
    var el = event.target;
    if (el && el.tagName === 'IMG') el.classList.add('is-broken');
  }, true);
})();
