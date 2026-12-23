"use strict";

(function () {
  const MAX_QTY = 20;
  const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;

  const state = {
    restaurant: {
      name: "MANNAN FOOD",
      work_hours: "09:00 - 23:00",
      delivery_fee: 15000,
    },
    includedSides: [],
    categories: [],
    itemsById: new Map(),
    activeCategoryId: "all",
    cart: new Map(), // item_id -> qty (1..20)
    isCartOpen: false,
  };

  const els = {
    workHoursText: document.getElementById("workHoursText"),
    deliveryBadge: document.getElementById("deliveryBadge"),
    includedBanner: document.getElementById("includedBanner"),
    includedThumbs: document.getElementById("includedThumbs"),
    categoryTabs: document.getElementById("categoryTabs"),
    menuList: document.getElementById("menuList"),
    openCartBtn: document.getElementById("openCartBtn"),
    cartBackdrop: document.getElementById("cartBackdrop"),
    cartSheet: document.getElementById("cartSheet"),
    cartIncludedNote: document.getElementById("cartIncludedNote"),
    cartItems: document.getElementById("cartItems"),
    closeCartBtn: document.getElementById("closeCartBtn"),
    clearCartBtn: document.getElementById("clearCartBtn"),
    summarySubtotal: document.getElementById("summarySubtotal"),
    summaryDelivery: document.getElementById("summaryDelivery"),
    summaryTotal: document.getElementById("summaryTotal"),
    confirmOrderBtn: document.getElementById("confirmOrderBtn"),
  };

  function formatSum(amount) {
    const safe = Math.max(0, Math.round(Number(amount) || 0));
    return safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " so'm";
  }

  function haptic(type, style) {
    if (!tg || !tg.HapticFeedback) return;
    try {
      if (type === "impact") tg.HapticFeedback.impactOccurred(style || "light");
      if (type === "selection") tg.HapticFeedback.selectionChanged();
      if (type === "notification") tg.HapticFeedback.notificationOccurred(style || "success");
    } catch (_) {
      // Ignore unsupported haptic calls on older clients
    }
  }

  function applyTelegramTheme() {
    if (!tg) return;
    const root = document.documentElement;
    const scheme = tg.colorScheme === "dark" ? "dark" : "light";
    root.setAttribute("data-theme", scheme);

    const tp = tg.themeParams || {};
    if (scheme === "dark" && tp.bg_color) {
      root.style.setProperty("--bg", tp.bg_color);
    }
    if (scheme === "dark" && tp.secondary_bg_color) {
      root.style.setProperty("--card", tp.secondary_bg_color);
    }
    if (tp.text_color) {
      root.style.setProperty("--text", tp.text_color);
    }
    if (tp.hint_color) {
      root.style.setProperty("--muted", tp.hint_color);
    }
  }

  function initTelegram() {
    if (!tg) return;
    tg.ready();
    tg.expand();
    applyTelegramTheme();
    tg.onEvent("themeChanged", applyTelegramTheme);

    if (tg.BackButton) {
      tg.BackButton.onClick(() => {
        if (state.isCartOpen) {
          closeCart();
        }
      });
    }
  }

  function updateQty(itemId, delta) {
    if (!state.itemsById.has(itemId)) return;
    const current = state.cart.get(itemId) || 0;
    const next = Math.min(MAX_QTY, Math.max(0, current + delta));

    if (next === 0) {
      state.cart.delete(itemId);
    } else {
      state.cart.set(itemId, next);
    }

    haptic("impact", "light");
    renderMenu();
    renderBottomBar();
    if (state.isCartOpen) {
      renderCartSheet();
    }
  }

  function computeTotals() {
    let count = 0;
    let subtotal = 0;
    let hasMainWithSides = false;

    for (const [id, qty] of state.cart.entries()) {
      const item = state.itemsById.get(id);
      if (!item) continue;
      count += qty;
      subtotal += Number(item.price) * qty;
      if (item.includes_sides) hasMainWithSides = true;
    }

    const deliveryFee = count > 0 ? Number(state.restaurant.delivery_fee || 0) : 0;
    return {
      count,
      subtotal,
      deliveryFee,
      total: subtotal + deliveryFee,
      hasMainWithSides,
    };
  }

  function renderHeaderMeta() {
    els.workHoursText.textContent = `Ish vaqti: ${state.restaurant.work_hours}`;
    els.deliveryBadge.textContent = `🚚 ${formatSum(state.restaurant.delivery_fee)}`;
  }

  function renderIncludedSidesBanner() {
    const sides = state.includedSides;
    if (!sides || sides.length === 0) {
      els.includedBanner.hidden = true;
      return;
    }
    els.includedBanner.hidden = false;
    els.includedThumbs.innerHTML = "";

    for (const side of sides) {
      const badge = document.createElement("span");
      badge.className = "included-thumb";
      badge.title = side.name;

      if (side.image) {
        const img = document.createElement("img");
        img.src = `img/${side.image}`;
        img.alt = side.name;
        img.addEventListener("error", () => {
          badge.textContent = side.emoji || "🍽️";
        });
        badge.appendChild(img);
      } else {
        badge.textContent = side.emoji || "🍽️";
      }
      els.includedThumbs.appendChild(badge);
    }
  }

  function renderTabs() {
    els.categoryTabs.innerHTML = "";
    const tabs = [{ id: "all", name: "✨ Barchasi" }, ...state.categories];

    for (const cat of tabs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cat-tab" + (state.activeCategoryId === cat.id ? " active" : "");
      btn.textContent = cat.name;
      btn.addEventListener("click", () => {
        state.activeCategoryId = cat.id;
        haptic("selection");
        renderTabs();
        renderMenu();
      });
      els.categoryTabs.appendChild(btn);
    }
  }

  function createDishMedia(item) {
    const media = document.createElement("div");
    media.className = "dish-media";

    const fallbackEmoji = document.createElement("span");
    fallbackEmoji.className = "dish-emoji";
    fallbackEmoji.textContent = item.emoji || "🍽️";

    if (item.image) {
      const img = document.createElement("img");
      img.src = `img/${item.image}`;
      img.alt = item.name;
      img.loading = "lazy";
      img.addEventListener("error", () => {
        media.innerHTML = "";
        media.appendChild(fallbackEmoji);
      });
      media.appendChild(img);
    } else {
      media.appendChild(fallbackEmoji);
    }
    return media;
  }

  function createStepper(itemId, qty) {
    const stepper = document.createElement("div");
    stepper.className = "qty-stepper";

    const decBtn = document.createElement("button");
    decBtn.type = "button";
    decBtn.className = "qty-btn";
    decBtn.textContent = "−";
    decBtn.setAttribute("aria-label", "Kamaytirish");
    decBtn.addEventListener("click", () => updateQty(itemId, -1));

    const val = document.createElement("span");
    val.className = "qty-value";
    val.textContent = String(qty);

    const incBtn = document.createElement("button");
    incBtn.type = "button";
    incBtn.className = "qty-btn";
    incBtn.textContent = "+";
    incBtn.disabled = qty >= MAX_QTY;
    incBtn.setAttribute("aria-label", "Ko'paytirish");
    incBtn.addEventListener("click", () => updateQty(itemId, 1));

    stepper.append(decBtn, val, incBtn);
    return stepper;
  }

  function createDishCard(item) {
    const card = document.createElement("article");
    card.className = "dish-card";

    const media = createDishMedia(item);

    const body = document.createElement("div");
    body.className = "dish-body";

    const title = document.createElement("h3");
    title.className = "dish-name";
    title.textContent = item.name;

    const desc = document.createElement("p");
    desc.className = "dish-desc";
    desc.textContent = item.desc || "";

    body.append(title, desc);

    if (item.includes_sides) {
      const sidesTag = document.createElement("span");
      sidesTag.className = "dish-sides-tag";
      sidesTag.textContent = "🎁 + Non, Choy, Salat";
      body.appendChild(sidesTag);
    }

    const footer = document.createElement("div");
    footer.className = "dish-footer";

    const price = document.createElement("span");
    price.className = "dish-price";
    price.textContent = formatSum(item.price);

    const qty = state.cart.get(item.id) || 0;
    if (qty > 0) {
      footer.append(price, createStepper(item.id, qty));
    } else {
      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "add-btn";
      addBtn.textContent = "+ Qo'shish";
      addBtn.addEventListener("click", () => updateQty(item.id, 1));
      footer.append(price, addBtn);
    }

    body.appendChild(footer);
    card.append(media, body);
    return card;
  }

  function renderMenu() {
    els.menuList.innerHTML = "";

    for (const cat of state.categories) {
      if (state.activeCategoryId !== "all" && state.activeCategoryId !== cat.id) {
        continue;
      }

      if (!cat.items || cat.items.length === 0) continue;

      if (state.activeCategoryId === "all") {
        const heading = document.createElement("h2");
        heading.className = "menu-section-title";
        heading.textContent = cat.name;
        els.menuList.appendChild(heading);
      }

      for (const item of cat.items) {
        els.menuList.appendChild(createDishCard(item));
      }
    }
  }

  function renderBottomBar() {
    const { count, subtotal } = computeTotals();
    if (count === 0) {
      els.openCartBtn.disabled = true;
      els.openCartBtn.innerHTML =
        '<span class="cta-left">🛒 Savatcha bo\'sh</span><span class="cta-right">0 so\'m</span>';
      return;
    }

    els.openCartBtn.disabled = false;
    els.openCartBtn.innerHTML = "";
    const left = document.createElement("span");
    left.className = "cta-left";
    left.textContent = `🛒 Savatchani ko'rish (${count})`;

    const right = document.createElement("span");
    right.className = "cta-right";
    right.textContent = formatSum(subtotal);

    els.openCartBtn.append(left, right);
  }

  function renderCartSheet() {
    els.cartItems.innerHTML = "";
    const { count, subtotal, deliveryFee, total, hasMainWithSides } = computeTotals();

    els.cartIncludedNote.hidden = !hasMainWithSides;

    if (count === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "Savatchangiz bo'sh.";
      els.cartItems.appendChild(empty);
      els.confirmOrderBtn.disabled = true;
    } else {
      els.confirmOrderBtn.disabled = false;
      for (const [id, qty] of state.cart.entries()) {
        const item = state.itemsById.get(id);
        if (!item) continue;

        const row = document.createElement("div");
        row.className = "cart-row";

        const info = document.createElement("div");
        info.className = "cart-row-info";

        const name = document.createElement("p");
        name.className = "cart-row-name";
        name.textContent = item.name;

        const price = document.createElement("span");
        price.className = "cart-row-price";
        price.textContent = `${formatSum(item.price)} × ${qty} = ${formatSum(item.price * qty)}`;

        info.append(name, price);
        row.append(info, createStepper(id, qty));
        els.cartItems.appendChild(row);
      }
    }

    els.summarySubtotal.textContent = formatSum(subtotal);
    els.summaryDelivery.textContent = formatSum(deliveryFee);
    els.summaryTotal.textContent = formatSum(total);
  }

  function openCart() {
    if (state.cart.size === 0) return;
    state.isCartOpen = true;
    renderCartSheet();
    els.cartBackdrop.hidden = false;
    els.cartSheet.hidden = false;
    if (tg && tg.BackButton) tg.BackButton.show();
  }

  function closeCart() {
    state.isCartOpen = false;
    els.cartBackdrop.hidden = true;
    els.cartSheet.hidden = true;
    if (tg && tg.BackButton) tg.BackButton.hide();
  }

  function submitOrder() {
    if (state.cart.size === 0) return;

    // Send ONLY item IDs and quantities — prices are always computed on the server.
    const items = Array.from(state.cart.entries()).map(([id, qty]) => ({
      id,
      qty: Math.min(MAX_QTY, Math.max(1, qty)),
    }));

    const payload = JSON.stringify({ items });

    if (tg && typeof tg.sendData === "function") {
      haptic("notification", "success");
      tg.sendData(payload);
    } else {
      alert("Buyurtmani yuborish uchun Mini App'ni Telegram bot ichidan oching.");
    }
  }

  async function loadMenu() {
    try {
      const response = await fetch("menu.json", { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();

      if (data.restaurant) {
        state.restaurant = { ...state.restaurant, ...data.restaurant };
      }
      state.includedSides = Array.isArray(data.included_sides) ? data.included_sides : [];
      state.categories = Array.isArray(data.categories) ? data.categories : [];
      state.itemsById.clear();

      for (const cat of state.categories) {
        for (const item of cat.items || []) {
          state.itemsById.set(item.id, item);
        }
      }

      renderHeaderMeta();
      renderIncludedSidesBanner();
      renderTabs();
      renderMenu();
      renderBottomBar();
    } catch (err) {
      els.menuList.innerHTML =
        '<div class="empty-state">Menyuni yuklashda xatolik yuz berdi. Sahifani yangilang.</div>';
      console.error("Failed to load menu.json:", err);
    }
  }

  els.openCartBtn.addEventListener("click", openCart);
  els.closeCartBtn.addEventListener("click", closeCart);
  els.cartBackdrop.addEventListener("click", closeCart);

  els.clearCartBtn.addEventListener("click", () => {
    state.cart.clear();
    haptic("impact", "medium");
    closeCart();
    renderMenu();
    renderBottomBar();
  });

  els.confirmOrderBtn.addEventListener("click", submitOrder);

  initTelegram();
  loadMenu();
})();
