import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { SecureStorage } from "@aparajita/capacitor-secure-storage";
const names = { google: "Google", github: "GitHub" };
const encode = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
export function setupAccount(socket, native, url, notice) {
  const trusted = native
    ? url === import.meta.env.VITE_SERVER && url.startsWith("https://")
    : url === location.origin && location.protocol === "https:";
  let profile = { enabled: [], linked: [] };
  const secureKey = "liget-session-v1";
  const proofKey = "liget-proof-v1";
  const request = async (data) => {
    const result = await socket.timeout(10000).emitWithAck("account", data);
    if (!result || result.error) throw Error();
    return result;
  };
  const refresh = () => {
    const el = document.querySelector("#account");
    if (!el) return;
    const { linked, enabled } = profile;
    const buttons = Object.keys(names)
      .filter((p) => !linked.includes(p) && (!native || enabled.includes(p)))
      .map(
        (p) =>
          '<button class="provider" data-a="login-' +
          p +
          '" ' +
          (enabled.includes(p) ? "" : "disabled") +
          ">" +
          names[p] +
          (enabled.includes(p)
            ? linked.length
              ? " csatolása"
              : " belépés"
            : " · nincs beállítva") +
          "</button>",
      )
      .join("");
    el.innerHTML =
      "<h2>" +
      (linked.length ? "Fiókod" : "Eredmények mentése") +
      "</h2><p>" +
      (linked.length
        ? "Csatlakoztatva · " + linked.map((p) => names[p]).join(" és ")
        : "Belépéskor az ezen az eszközön vendégként elért online eredményeid is a fiókodba kerülnek.") +
      "</p>" +
      (socket.connected && trusted
        ? buttons +
          (linked.length
            ? '<button class="provider" data-a="logout">Kijelentkezés</button>'
            : "")
        : "<p>A belépéshez nyisd meg a játékot a nyilvános HTTPS-címen, aktív kapcsolattal.</p>");
  };
  socket.on("profile", (p) => {
    profile = p;
    refresh();
  });
  socket.on("disconnect", refresh);
  async function finish(hash) {
    if (!trusted) return;
    if (hash === "#login-failed") {
      notice("A belépés megszakadt.");
      return;
    }
    if (!/^#liget=[A-Za-z0-9_-]{43}$/.test(hash)) return;
    try {
      const proof = native
        ? await SecureStorage.getItem(proofKey)
        : sessionStorage.getItem(proofKey);
      if (!proof) throw Error();
      const { receipt } = await request({
        type: "finish",
        proof,
        grant: hash.slice(7),
      });
      if (native) {
        await SecureStorage.setItem(secureKey, receipt);
        await SecureStorage.removeItem(proofKey);
        await Browser.close().catch(() => {});
      } else {
        sessionStorage.removeItem(proofKey);
        const response = await fetch("/auth/session", {
          method: "POST",
          headers: { "X-Liget-Receipt": receipt },
        });
        if (!response.ok) throw Error();
      }
      location.reload();
    } catch {
      notice(
        "Nem sikerült a belépés. Lehet, hogy ez a fiók már másik játékoshoz tartozik.",
      );
    }
  }
  async function start() {
    if (trusted && native) {
      try {
        const handle = ({ url }) => {
          if (!url.startsWith("hu.merenyimiklos.sudokuliget://login#liget="))
            return;
          const run = () => finish(new URL(url).hash);
          if (socket.connected) run();
          else socket.once("connect", run);
        };
        await App.addListener("appUrlOpen", handle);
        socket.auth.session = await SecureStorage.getItem(secureKey);
        const launch = await App.getLaunchUrl();
        if (launch) handle(launch);
      } catch {
        notice("A biztonságos tároló nem érhető el.");
      }
    } else if (trusted && location.hash) {
      const hash = location.hash;
      history.replaceState(null, "", "/");
      socket.once("connect", () => finish(hash));
    }
    if (url) socket.connect();
  }
  async function act(a) {
    try {
      if (!trusted || !socket.connected) throw Error();
      if (a === "logout") {
        await request({ type: "logout" });
        if (native) await SecureStorage.removeItem(secureKey);
        delete localStorage.guest;
        delete localStorage.last;
        location.reload();
        return;
      }
      const provider = a.slice(6);
      if (
        profile.linked.length &&
        !confirm(
          "Hozzákapcsolod a " +
            names[provider] +
            "-fiókodat a jelenlegi játékoshoz?",
        )
      )
        return;
      const proof = encode(crypto.getRandomValues(new Uint8Array(32)));
      const challenge = encode(
        new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(proof),
          ),
        ),
      );
      const result = await request({ type: "begin", provider, challenge });
      if (new URL(result.url).origin !== url) throw Error();
      if (native) {
        await SecureStorage.setItem(proofKey, proof);
        await Browser.open({ url: result.url });
      } else {
        sessionStorage.setItem(proofKey, proof);
        location.assign(result.url);
      }
    } catch {
      notice("Nem sikerült kapcsolódni a belépéshez.");
    }
  }
  return { start, refresh, act };
}
