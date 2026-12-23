/*!
 * NexusPay button. Add this file to any website, then either
 *   <button data-nexuspay="PAYMENT LINK" data-success="/thanks">Pay</button>
 * or call NexusPay.open(linkOrPromise, { onPaid, onClose }) from a click.
 * It never sees payment details: checkout runs in its own window on the gateway.
 */
(() => {
  const gateway = new URL(document.currentScript.src).origin;

  function check(link) {
    const url = new URL(link, gateway);
    if (url.origin !== gateway || !url.pathname.startsWith("/pay/")) throw new Error("This is not a NexusPay payment link.");
    return url.href;
  }

  /** `link` may be a promise, so your server can create it after the click. */
  async function open(link, { onPaid, onClose } = {}) {
    // The window opens during the click, because browsers block windows that open later.
    const size = "popup,width=520,height=820,left=" + Math.max(0, (screen.width - 520) / 2);
    const popup = window.open("about:blank", "_blank", size);
    let url;
    try {
      url = check(await link);
    } catch (problem) {
      popup?.close();
      throw problem;
    }
    // A phone or a blocker may refuse the window. The same page works in this tab.
    if (!popup) return void location.assign(url);
    popup.location.replace(url);

    let paid = false;
    function hear(event) {
      if (paid || event.origin !== gateway || event.source !== popup || event.data?.type !== "nexuspay.paid") return;
      paid = true;
      onPaid?.({ payment_id: event.data.payment_id, status: event.data.status });
    }
    addEventListener("message", hear);
    const watch = setInterval(() => {
      if (!popup.closed) return;
      clearInterval(watch);
      removeEventListener("message", hear);
      onClose?.({ paid });
    }, 400);
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest?.("[data-nexuspay]");
    if (!button) return;
    event.preventDefault();
    open(button.dataset.nexuspay, {
      onPaid(detail) {
        button.dispatchEvent(new CustomEvent("nexuspay:paid", { bubbles: true, detail }));
        if (button.dataset.success) location.assign(button.dataset.success);
      },
    }).catch(console.error);
  });

  window.NexusPay = { open };
})();
