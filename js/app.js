const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const WA = '+59179344444';
const BS = value => 'Bs ' + Number(value).toLocaleString('es-BO', { maximumFractionDigits: 2 });
const esc = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}[character]));

async function api(url, options = {}) {
  const headers = { Accept: 'application/json', ...options.headers };
  const request = { ...options, headers, credentials: 'same-origin' };
  if (options.body && typeof options.body !== 'string') {
    headers['Content-Type'] = 'application/json';
    request.body = JSON.stringify(options.body);
  }
  const response = await fetch(url, request);
  if (response.status === 204) return null;
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'No se pudo completar la solicitud.');
  return result;
}

function toast(message) {
  const element = document.createElement('div');
  element.className = 'toast';
  element.textContent = message;
  document.body.append(element);
  setTimeout(() => element.remove(), 2200);
}

function showError(container, error) {
  container.innerHTML = `<div class="panel"><p role="alert">${esc(error.message)}</p><button class="btn sm" id="reintentar">Reintentar</button></div>`;
  $('#reintentar', container).onclick = () => location.reload();
}

/* ---------- Tienda ---------- */
async function inicio() {
  const catalog = $('#cat');
  let filter = 'Todos';
  let products;
  $$('[data-wa]').forEach(link => { link.href = wa('Hola Yovicell, quisiera información sobre sus celulares.'); });
  try {
    products = await api('/api/products');
  } catch (error) {
    showError(catalog, error);
    return;
  }

  const brands = ['Todos', ...new Set(products.map(product => product.marca))];
  const render = () => {
    $('#filtros').innerHTML = brands.map(brand =>
      `<button class="${brand === filter ? 'on' : ''}" data-m="${esc(brand)}">${esc(brand)}</button>`
    ).join('');
    const visibleProducts = products.filter(product => filter === 'Todos' || product.marca === filter);
    catalog.innerHTML = visibleProducts.map(product => {
      const stockTag = product.stock === 0
        ? '<span class="tag no">Agotado</span>'
        : product.stock <= 2
          ? `<span class="tag bajo">Quedan ${product.stock}</span>`
          : '<span class="tag">Disponible</span>';
      return `<article class="card">
        <div class="mini" style="background:linear-gradient(160deg,${esc(product.color)},#17123f)"></div>
        <h3>${esc(product.marca)} ${esc(product.modelo)}</h3>
        <div class="gb">${esc(product.gb)}</div>
        <div class="pr">${BS(product.precio)}</div>${stockTag}
        <a class="btn wa" target="_blank" rel="noopener" href="${wa(`Hola Yovicell, me interesa el ${product.marca} ${product.modelo} (${product.gb}) de ${BS(product.precio)}. ¿Lo tienen disponible?`)}">Me interesa</a>
      </article>`;
    }).join('') || '<p>No hay productos en esta marca.</p>';

    $$('.card', catalog).forEach(card => {
      card.onmousemove = event => {
        const bounds = card.getBoundingClientRect();
        const x = (event.clientX - bounds.left) / bounds.width - 0.5;
        const y = (event.clientY - bounds.top) / bounds.height - 0.5;
        card.style.transform = `rotateY(${x * 14}deg) rotateX(${-y * 14}deg)`;
      };
      card.onmouseleave = () => { card.style.transform = ''; };
    });
  };

  $('#filtros').onclick = event => {
    const brand = event.target.dataset.m;
    if (brand) {
      filter = brand;
      render();
    }
  };
  render();
}

function wa(message) {
  return `https://wa.me/${WA}?text=${encodeURIComponent(message)}`;
}

/* ---------- Acceso ---------- */
function login() {
  const reveal = $('#ver-clave');
  reveal.onclick = () => {
    const password = $('#c');
    const visible = password.type === 'text';
    password.type = visible ? 'password' : 'text';
    reveal.textContent = visible ? 'Mostrar' : 'Ocultar';
    reveal.setAttribute('aria-label', visible ? 'Mostrar contraseña' : 'Ocultar contraseña');
    reveal.setAttribute('aria-pressed', String(!visible));
  };

  $('#f').onsubmit = async event => {
    event.preventDefault();
    const error = $('#err');
    error.textContent = '';
    const submit = $('.login-submit');
    submit.disabled = true;
    try {
      const result = await api('/api/login', {
        method: 'POST',
        body: { username: $('#u').value.trim(), password: $('#c').value }
      });
      location.href = result.user.role === 'admin' ? 'panel.html' : 'vendedor.html';
    } catch (exception) {
      error.textContent = exception.message;
    } finally {
      submit.disabled = false;
    }
  };
}

/* ---------- Interfaz del vendedor ---------- */
async function vendedor() {
  let session;
  try {
    ({ user: session } = await api('/api/me'));
  } catch (error) {
    showError($('#view'), error);
    return;
  }
  if (!session) {
    location.href = 'login.html';
    return;
  }
  if (session.role === 'admin') {
    location.href = 'panel.html';
    return;
  }

  const tabs = [['vender', 'Nueva venta'], ['garantia', 'Garantías']];
  let currentTab = tabs[0][0];
  let warrantyQuery = '';
  let warrantyTimer;
  $('#quien').textContent = `${session.name} · Vendedor`;
  $('#nombre').textContent = session.name.split(/\s+/)[0];

  $('#salir').onclick = async () => {
    try {
      await api('/api/logout', { method: 'POST' });
      location.href = 'login.html';
    } catch (error) {
      toast(error.message);
    }
  };

  async function draw() {
    $('#tabs').innerHTML = tabs.map(([key, label]) =>
      `<button class="${key === currentTab ? 'on' : ''}" data-t="${key}" ${key === currentTab ? 'aria-current="page"' : ''}>${label}</button>`
    ).join('');
    const view = $('#view');
    try {
      if (currentTab === 'vender') {
        const products = (await api('/api/products')).filter(product => product.stock > 0);
        view.innerHTML = `<section class="seller-section">
          <div class="seller-section-heading">
            <div><span class="eyebrow">Registrar venta</span><h2>Completa los datos del cliente</h2></div>
            <span class="seller-count">${products.length} producto${products.length === 1 ? '' : 's'} disponible${products.length === 1 ? '' : 's'}</span>
          </div>
          <div class="panel seller-form-panel"><form id="venta" class="form">
            <div><label for="pid">Producto</label><select id="pid" name="pid" ${products.length ? '' : 'disabled'}>
              ${products.map(product => `<option value="${product.id}" data-price="${product.precio}">${esc(product.marca)} ${esc(product.modelo)} (${product.stock} disp.)</option>`).join('')}
            </select></div>
            <div><label for="comprador">Nombre del comprador</label><input id="comprador" name="comprador" maxlength="120" required></div>
            <div><label for="contacto">CI o teléfono</label><input id="contacto" name="contacto" maxlength="80" required></div>
            <div><label for="imei">IMEI</label><input id="imei" name="imei" maxlength="80" required></div>
            <div><label for="precioVenta">Precio final (Bs)</label><input id="precioVenta" name="precio" type="number" min="0.01" step="0.01" value="${products[0]?.precio || ''}" required></div>
            <div><label for="garantia">Garantía (meses)</label><select id="garantia" name="garantia"><option>3</option><option selected>6</option><option>12</option></select></div>
            <button class="btn" ${products.length ? '' : 'disabled'}>Marcar como vendido</button>
          </form>${products.length ? '' : '<p class="hint">No hay productos con stock. Pide al administrador que actualice el inventario.</p>'}</div>
        </section>`;
      } else {
        const sales = await api(`/api/warranties?q=${encodeURIComponent(warrantyQuery)}`);
        const rows = sales.map(sale => {
          const expiry = new Date(sale.vence);
          const active = expiry > new Date();
          return `<tr><td>${esc(sale.comprador)}<br><small>${esc(sale.contacto)}</small></td>
            <td>${esc(sale.producto)}</td><td>${esc(sale.imei)}</td>
            <td>${new Date(sale.fecha).toLocaleDateString('es-BO')}</td>
            <td><span class="tag${active ? '' : ' no'}">${active ? 'Vigente' : 'Vencida'}</span><br>
            <small>hasta ${expiry.toLocaleDateString('es-BO')}</small></td></tr>`;
        }).join('');
        view.innerHTML = `<section class="seller-section">
          <div class="seller-section-heading">
            <div><span class="eyebrow">Garantías</span><h2>Consulta una venta</h2></div>
          </div>
          <div class="panel seller-search"><label for="bq">Buscar por nombre, IMEI o CI</label>
            <input id="bq" value="${esc(warrantyQuery)}" placeholder="Ej. Juan Pérez"></div>
          <div class="panel"><table><tr><th>Comprador</th><th>Producto</th><th>IMEI</th><th>Compró</th><th>Garantía</th></tr>
          ${rows || '<tr><td colspan="5">No se encontraron ventas con esos datos.</td></tr>'}</table></div>
        </section>`;
      }
    } catch (error) {
      showError(view, error);
      return;
    }

    const saleForm = $('#venta');
    if (saleForm) {
      const productSelect = $('#pid', saleForm);
      productSelect.onchange = () => {
        $('#precioVenta', saleForm).value = productSelect.selectedOptions[0]?.dataset.price || '';
      };
      saleForm.onsubmit = async event => {
        event.preventDefault();
        const form = Object.fromEntries(new FormData(saleForm));
        const submit = $('button[type="submit"]', saleForm) || $('button', saleForm);
        submit.disabled = true;
        try {
          await api('/api/sales', {
            method: 'POST',
            body: {
              productId: Number(form.pid),
              comprador: form.comprador,
              contacto: form.contacto,
              imei: form.imei,
              precio: Number(form.precio),
              garantia: Number(form.garantia)
            }
          });
          toast('Venta registrada');
          await draw();
        } catch (error) {
          toast(error.message);
          submit.disabled = false;
        }
      };
    }

    const search = $('#bq');
    if (search) search.oninput = () => {
      warrantyQuery = search.value;
      clearTimeout(warrantyTimer);
      warrantyTimer = setTimeout(() => {
        const cursor = search.selectionStart;
        draw().then(() => {
          const next = $('#bq');
          if (next) {
            next.focus();
            next.setSelectionRange(cursor, cursor);
          }
        });
      }, 250);
    };
  }

  document.addEventListener('click', async event => {
    const tab = event.target.closest('[data-t]');
    if (!tab) return;
    currentTab = tab.dataset.t;
    await draw();
  });

  await draw();
}

/* ---------- Panel ---------- */
async function panel() {
  let session;
  try {
    ({ user: session } = await api('/api/me'));
  } catch (error) {
    showError($('#view'), error);
    return;
  }
  if (!session) {
    location.href = 'login.html';
    return;
  }

  if (session.role !== 'admin') {
    location.href = 'vendedor.html';
    return;
  }
  const tabs = [['resumen', 'Resumen'], ['inventario', 'Inventario'], ['ventas', 'Ventas'], ['vender', 'Registrar venta'], ['garantia', 'Garantías'], ['equipo', 'Equipo']];
  let currentTab = tabs[0][0];
  let warrantyQuery = '';
  let warrantyTimer;
  $('#quien').textContent = `${session.name} (${session.role === 'admin' ? 'admin' : 'vendedor'})`;

  $('#salir').onclick = async () => {
    try {
      await api('/api/logout', { method: 'POST' });
      location.href = 'login.html';
    } catch (error) {
      toast(error.message);
    }
  };

  const views = {
    async resumen() {
      const data = await api('/api/dashboard');
      const maximum = Math.max(1, ...data.days.map(day => day.count));
      const days = data.days.map(day => {
        const date = new Date(`${day.day}T12:00:00-04:00`);
        const label = date.toLocaleDateString('es-BO', { weekday: 'short' });
        return `<div style="height:${day.count / maximum * 100}%" title="${day.count} ventas"><span>${label} · ${day.count}</span></div>`;
      }).join('');
      const lowStock = data.lowStock.length
        ? data.lowStock.map(product => `<p>${esc(product.marca)} ${esc(product.modelo)}: <b>${product.stock}</b> unidades</p>`).join('')
        : '<p>Todo el stock está al día.</p>';
      return `<div class="stats">
        <div class="stat">Ventas hoy<b>${data.today}</b></div>
        <div class="stat">Ingresos del mes<b>${BS(data.revenue)}</b></div>
        <div class="stat">Celulares en stock<b>${data.stock}</b></div>
      </div>
      <h3 style="margin-bottom:12px">Ventas de los últimos 7 días</h3>
      <div class="chart" style="margin-bottom:34px">${days}</div>
      <div class="panel"><h3 style="margin-bottom:10px">Stock bajo</h3>${lowStock}</div>`;
    },

    async inventario() {
      const products = await api('/api/products');
      return `<div class="panel"><h3>Agregar producto</h3>
        <form id="nuevo" class="form">
          <div><label for="marca">Marca</label><input id="marca" name="marca" maxlength="80" required></div>
          <div><label for="modelo">Modelo</label><input id="modelo" name="modelo" maxlength="120" required></div>
          <div><label for="gb">Memoria</label><input id="gb" name="gb" maxlength="40" placeholder="128 GB" required></div>
          <div><label for="precio">Precio (Bs)</label><input id="precio" name="precio" type="number" min="0.01" step="0.01" required></div>
          <div><label for="stock">Stock inicial</label><input id="stock" name="stock" type="number" min="0" step="1" required></div>
          <div><label for="color">Color</label><input id="color" name="color" type="color" value="#4f8bff"></div>
          <button class="btn">Guardar producto</button>
        </form></div>
        <div class="panel"><table><tr><th>Producto</th><th>Precio</th><th>Stock</th><th>Aumentar stock</th></tr>
        ${products.map(product => `<tr><td>${esc(product.marca)} ${esc(product.modelo)} · ${esc(product.gb)}</td>
          <td>${BS(product.precio)}</td><td><b>${product.stock}</b></td><td>
          <button class="btn sm" data-add="${product.id}" data-n="1">+1</button>
          <button class="btn sm alt" data-add="${product.id}" data-n="5">+5</button>
          <button class="btn sm alt" data-add="${product.id}" data-n="10">+10</button></td></tr>`).join('')}
        </table></div>`;
    },

    async ventas() {
      const sales = await api('/api/sales');
      return `<div class="bar"><h3>Historial de ventas (${sales.length})</h3>
        <button class="btn sm" id="csv">Descargar Excel (CSV)</button></div>
        <div class="panel"><table><tr><th>Fecha</th><th>Producto</th><th>Comprador</th><th>IMEI</th><th>Precio</th><th>Vendedor</th></tr>
        ${sales.map(sale => `<tr><td>${new Date(sale.fecha).toLocaleDateString('es-BO')}</td>
          <td>${esc(sale.producto)}</td><td>${esc(sale.comprador)}</td><td>${esc(sale.imei)}</td>
          <td>${BS(sale.precio)}</td><td>${esc(sale.vendedor)}</td></tr>`).join('')
          || '<tr><td colspan="6">Aún no hay ventas. Registra la primera en la pestaña Registrar venta.</td></tr>'}
        </table></div>`;
    },

    async vender() {
      const products = (await api('/api/products')).filter(product => product.stock > 0);
      return `<div class="panel"><h3>Registrar venta</h3>
        <form id="venta" class="form">
          <div><label for="pid">Producto</label><select id="pid" name="pid" ${products.length ? '' : 'disabled'}>
            ${products.map(product => `<option value="${product.id}" data-price="${product.precio}">${esc(product.marca)} ${esc(product.modelo)} (${product.stock} disp.)</option>`).join('')}
          </select></div>
          <div><label for="comprador">Nombre del comprador</label><input id="comprador" name="comprador" maxlength="120" required></div>
          <div><label for="contacto">CI o teléfono</label><input id="contacto" name="contacto" maxlength="80" required></div>
          <div><label for="imei">IMEI</label><input id="imei" name="imei" maxlength="80" required></div>
          <div><label for="precioVenta">Precio final (Bs)</label><input id="precioVenta" name="precio" type="number" min="0.01" step="0.01" value="${products[0]?.precio || ''}" required></div>
          <div><label for="garantia">Garantía (meses)</label><select id="garantia" name="garantia"><option>3</option><option selected>6</option><option>12</option></select></div>
          <button class="btn" ${products.length ? '' : 'disabled'}>Marcar como vendido</button>
        </form>${products.length ? '' : '<p class="hint">No hay productos con stock. Pide al dueño que aumente el inventario.</p>'}
      </div>`;
    },

    async garantia() {
      const sales = await api(`/api/warranties?q=${encodeURIComponent(warrantyQuery)}`);
      const rows = sales.map(sale => {
        const expiry = new Date(sale.vence);
        const active = expiry > new Date();
        return `<tr><td>${esc(sale.comprador)}<br><small>${esc(sale.contacto)}</small></td>
          <td>${esc(sale.producto)}</td><td>${esc(sale.imei)}</td>
          <td>${new Date(sale.fecha).toLocaleDateString('es-BO')}</td>
          <td><span class="tag${active ? '' : ' no'}">${active ? 'Vigente' : 'Vencida'}</span><br>
          <small>hasta ${expiry.toLocaleDateString('es-BO')}</small></td></tr>`;
      }).join('');
      return `<div class="panel"><label for="bq">Buscar por nombre, IMEI o CI</label>
        <input id="bq" value="${esc(warrantyQuery)}" placeholder="Ej. Juan Pérez"></div>
        <div class="panel"><table><tr><th>Comprador</th><th>Producto</th><th>IMEI</th><th>Compró</th><th>Garantía</th></tr>
        ${rows || '<tr><td colspan="5">No se encontraron ventas con esos datos.</td></tr>'}</table></div>`;
    },

    async equipo() {
      const users = await api('/api/users');
      return `<div class="panel"><h3>Crear cuenta de vendedor</h3>
        <p class="hint">La contraseña debe tener al menos 12 caracteres.</p>
        <form id="nuevo-usuario" class="form">
          <div><label for="nombreUsuario">Nombre</label><input id="nombreUsuario" name="name" maxlength="80" required></div>
          <div><label for="usuario">Usuario</label><input id="usuario" name="username" minlength="3" maxlength="32" pattern="[a-zA-Z0-9._-]+" autocomplete="username" required></div>
          <div><label for="claveUsuario">Contraseña</label><input id="claveUsuario" name="password" type="password" minlength="12" autocomplete="new-password" required></div>
          <button class="btn">Crear vendedor</button>
        </form></div>
        <div class="panel"><h3>Equipo</h3><table><tr><th>Nombre</th><th>Usuario</th><th>Rol</th><th>Creado</th></tr>
        ${users.map(user => `<tr><td>${esc(user.name)}</td><td>${esc(user.username)}</td><td>${user.role === 'admin' ? 'Administrador' : 'Vendedor'}</td>
          <td>${new Date(user.createdAt).toLocaleDateString('es-BO')}</td></tr>`).join('')}
        </table></div>`;
    }
  };

  async function draw() {
    $('#tabs').innerHTML = tabs.map(([key, label]) =>
      `<button class="${key === currentTab ? 'on' : ''}" data-t="${key}">${label}</button>`
    ).join('');
    const view = $('#view');
    try {
      view.innerHTML = await views[currentTab]();
    } catch (error) {
      showError(view, error);
      return;
    }

    const productForm = $('#nuevo');
    if (productForm) productForm.onsubmit = async event => {
      event.preventDefault();
      const form = Object.fromEntries(new FormData(productForm));
      try {
        await api('/api/products', { method: 'POST', body: { ...form, precio: Number(form.precio), stock: Number(form.stock) } });
        toast('Producto guardado');
        await draw();
      } catch (error) {
        toast(error.message);
      }
    };

    const saleForm = $('#venta');
    if (saleForm) {
      const productSelect = $('#pid', saleForm);
      productSelect.onchange = () => {
        $('#precioVenta', saleForm).value = productSelect.selectedOptions[0]?.dataset.price || '';
      };
      saleForm.onsubmit = async event => {
        event.preventDefault();
        const form = Object.fromEntries(new FormData(saleForm));
        const submit = $('button[type="submit"]', saleForm) || $('button', saleForm);
        submit.disabled = true;
        try {
          await api('/api/sales', {
            method: 'POST',
            body: {
              productId: Number(form.pid),
              comprador: form.comprador,
              contacto: form.contacto,
              imei: form.imei,
              precio: Number(form.precio),
              garantia: Number(form.garantia)
            }
          });
          toast('Venta registrada');
          await draw();
        } catch (error) {
          toast(error.message);
          submit.disabled = false;
        }
      };
    }

    const newUserForm = $('#nuevo-usuario');
    if (newUserForm) newUserForm.onsubmit = async event => {
      event.preventDefault();
      const form = Object.fromEntries(new FormData(newUserForm));
      try {
        await api('/api/users', { method: 'POST', body: form });
        toast('Vendedor creado');
        await draw();
      } catch (error) {
        toast(error.message);
      }
    };

    const search = $('#bq');
    if (search) search.oninput = () => {
      warrantyQuery = search.value;
      clearTimeout(warrantyTimer);
      warrantyTimer = setTimeout(() => {
        const cursor = search.selectionStart;
        draw().then(() => {
          const next = $('#bq');
          if (next) {
            next.focus();
            next.setSelectionRange(cursor, cursor);
          }
        });
      }, 250);
    };

    const csvButton = $('#csv');
    if (csvButton) csvButton.onclick = async () => {
      try {
        const sales = await api('/api/sales');
        const rows = [
          ['Fecha', 'Producto', 'Comprador', 'Contacto', 'IMEI', 'Precio', 'Garantia (meses)', 'Vendedor'],
          ...sales.map(sale => [
            String(sale.fecha).slice(0, 10), sale.producto, sale.comprador, sale.contacto,
            sale.imei, sale.precio, sale.garantia, sale.vendedor
          ])
        ];
        const csv = rows.map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\n');
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
        link.download = 'ventas-yovicell.csv';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      } catch (error) {
        toast(error.message);
      }
    };
  }

  document.addEventListener('click', async event => {
    const tab = event.target.closest('[data-t]');
    const stockButton = event.target.closest('[data-add]');
    if (tab) {
      currentTab = tab.dataset.t;
      await draw();
    } else if (stockButton) {
      try {
        await api(`/api/products/${stockButton.dataset.add}/stock`, {
          method: 'PATCH',
          body: { amount: Number(stockButton.dataset.n) }
        });
        toast(`+${stockButton.dataset.n} unidades`);
        await draw();
      } catch (error) {
        toast(error.message);
      }
    }
  });

  await draw();
}

const page = document.body.dataset.page;
if (page === 'inicio') inicio();
if (page === 'login') login();
if (page === 'vendedor') vendedor();
if (page === 'panel') panel();
