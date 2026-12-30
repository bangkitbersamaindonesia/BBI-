import {canManageProducts} from './product-management.js';
import {demoStore as store, subscribeDemo} from './demo-store.js';
import {salesCatalog} from './workspace-access.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, char => (
  {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]
));
const money = value => 'Rp ' + new Intl.NumberFormat('id-ID').format(value);

export function mountSalesTools(root, user, openProductManager) {


  root.innerHTML = `<section class="panel">
    ${canManageProducts(store,user)?'<div style="padding:16px"><button type="button" class="secondary-button" data-manage-catalog>Kelola SKU · Tambah / Edit / Delete</button></div>':''}
    <div class="panel-head"><div>
      <h2 class="catalog-title">SKU Center · Katalog Produk</h2>
      <p>Foto produk, nama / kode SKU, size, warna dan harga jual per pcs.</p>
    </div><label>Cari produk<input type="search" id="catalog-search" placeholder="Nama, SKU, size, warna…"></label></div>
    <p id="catalog-count"></p><p class="catalog-message" role="status"></p>
    <div id="sales-catalog" class="sales-catalog"></div>
  </section>`;
  const search = root.querySelector('#catalog-search');
  function render() {
    const products = salesCatalog(store.products, search.value);
    root.querySelector('#catalog-count').textContent = `${products.length} produk`;
    root.querySelector('#sales-catalog').innerHTML = products.map(product => `
      <article class="catalog-card">
        <div class="catalog-image">${product.photos[0]
          ? `<img src="${esc(product.photos[0].src)}" alt="${esc(product.name)}" loading="lazy" width="240" height="240">`
          : '<span>Belum ada foto produk</span>'}</div>
        <div class="catalog-body">
          <h3>${esc(product.name)}</h3><p>${esc(product.sku)}</p>
          <p>${esc(product.size)} · ${esc(product.color)}</p>
          <strong>${money(product.sellingPrice)} / pcs</strong>
          ${product.photos.length > 1 ? `<div class="catalog-thumbnails">${product.photos.map((photo,index) => `
            <button type="button" data-catalog-photo="${esc(photo.src)}" aria-label="Foto ${index+1} ${esc(product.sku)}">
              <img src="${esc(photo.src)}" alt="Foto ${index+1}" loading="lazy" width="48" height="48">
            </button>`).join('')}</div>` : ''}
        </div>
      </article>`).join('') || '<p>Tidak ada produk yang sesuai.</p>';
  }
  root.querySelector('[data-manage-catalog]')?.addEventListener('click',()=>{if(canManageProducts(store,user))openProductManager?.();});
  search.addEventListener('input', render);
  root.addEventListener('click', event => {
    const photo = event.target.closest('[data-catalog-photo]');
    if (photo) photo.closest('.catalog-card').querySelector('.catalog-image img').src = photo.dataset.catalogPhoto;
  });
  subscribeDemo(render);
  render();
}
