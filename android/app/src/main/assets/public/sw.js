/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "cf18f29c0646d3afe38ec62e53404d4f"
  }, {
    "url": "pwa-512x512.png",
    "revision": "67b041987cc953ad51f31b826cd3d2be"
  }, {
    "url": "pwa-192x192.png",
    "revision": "46dec1f650c564579bc01b3fdfb999ac"
  }, {
    "url": "index.html",
    "revision": "b459b7c019c509169b5c19607deb10a3"
  }, {
    "url": "icon.svg",
    "revision": "4d2679f3c8718329fc648ef55cfa0901"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "4645562434f07681fd9785107a6aff60"
  }, {
    "url": "src/assets/images/system_snes_hardware_1797017684583.jpg",
    "revision": "20a6ab7a182cd21c3ead6235b611ffb9"
  }, {
    "url": "src/assets/images/system_playstation_hardware_1797017684543.jpg",
    "revision": "ff4e1223d111748a27ddec25197ff0bd"
  }, {
    "url": "src/assets/images/system_nes_hardware_1797017682266.jpg",
    "revision": "85f8484619fd0325bae372fd0f81e7ec"
  }, {
    "url": "src/assets/images/system_genesis_hardware_1797017683984.jpg",
    "revision": "b9a946cc1f4af9b386a62c795cb3b8f1"
  }, {
    "url": "src/assets/images/system_gameboy_hardware_1797017685224.jpg",
    "revision": "89d6fa7285a1206d9714b8d70b63f88d"
  }, {
    "url": "src/assets/images/system_arcade_cabinet_1797017685399.jpg",
    "revision": "d1aaa75fe6f72b7905f7d4e3b0deddf3"
  }, {
    "url": "assets/web-BZDuerTu.js",
    "revision": null
  }, {
    "url": "assets/index-DlVbe62v.js",
    "revision": null
  }, {
    "url": "assets/index-CgZTOB8_.css",
    "revision": null
  }, {
    "url": "assets/systems/snes.png",
    "revision": null
  }, {
    "url": "assets/systems/playstation.png",
    "revision": null
  }, {
    "url": "assets/systems/pcengine.png",
    "revision": null
  }, {
    "url": "assets/systems/ngpc.png",
    "revision": null
  }, {
    "url": "assets/systems/nes.png",
    "revision": null
  }, {
    "url": "assets/systems/mame.png",
    "revision": null
  }, {
    "url": "assets/systems/genesis.png",
    "revision": null
  }, {
    "url": "assets/systems/gbc.png",
    "revision": null
  }, {
    "url": "assets/systems/gba.png",
    "revision": null
  }, {
    "url": "assets/systems/gb.png",
    "revision": null
  }, {
    "url": "assets/systems/gamegear.png",
    "revision": null
  }, {
    "url": "assets/systems/fbneo.png",
    "revision": null
  }, {
    "url": "assets/systems/cps3.png",
    "revision": null
  }, {
    "url": "assets/systems/cps2.png",
    "revision": null
  }, {
    "url": "assets/systems/cps1.png",
    "revision": null
  }, {
    "url": "assets/systems/atarilynx.png",
    "revision": null
  }, {
    "url": "assets/systems/atari7800.png",
    "revision": null
  }, {
    "url": "assets/systems/atari5200.png",
    "revision": null
  }, {
    "url": "assets/systems/atari2600.png",
    "revision": null
  }, {
    "url": "assets/systems/arcade.png",
    "revision": null
  }, {
    "url": "assets/systems/amstradcpc.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Neon_Retro_Arcade_Emulator_UI_Showcase_00f13195.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Gemini_Generated_Image_kbbz5ekbbz5ekbbz_3226272a.jpeg",
    "revision": null
  }, {
    "url": "assets/aistudio/Gemini_Generated_Image__1__3226272a.jpeg",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "4645562434f07681fd9785107a6aff60"
  }, {
    "url": "icon.svg",
    "revision": "4d2679f3c8718329fc648ef55cfa0901"
  }, {
    "url": "pwa-192x192.png",
    "revision": "46dec1f650c564579bc01b3fdfb999ac"
  }, {
    "url": "pwa-512x512.png",
    "revision": "67b041987cc953ad51f31b826cd3d2be"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "cf18f29c0646d3afe38ec62e53404d4f"
  }, {
    "url": "manifest.webmanifest",
    "revision": "0edf6b27ea22d0a7ed762e77624a7fd4"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//, /^\/cores\//, /^\/homebrew-vault\//, /^\/bios\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/\/(src\/assets|assets|homebrew-vault\/media)\/.*\.(png|jpg|jpeg|svg|webp)$/i, new workbox.CacheFirst({
    "cacheName": "arcade-artwork-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 200,
      maxAgeSeconds: 2592000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
