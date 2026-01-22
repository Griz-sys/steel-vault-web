'use client';

import Link from 'next/link';
import clsx from 'clsx';
import React, { useState } from 'react';
import { useSession } from 'next-auth/react';
import { signOut } from "next-auth/react";
import { useRouter } from 'next/navigation';
import useClientStore from "@/stores/clientStore";
import useUserStore from "@/stores/userStore";
import useDrawingStore from "@/stores/useDrawingStore";
import useRoleStore from "@/stores/roleStore";
import useLoadingStore from "@/stores/loadingStore";

const Navbar = ({ isLoggedIn = false, adminOnly = false }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const router = useRouter();
  const { data: session } = useSession();

  return (
    <nav
      className=" px-4 py-2"
      style={{ background: 'linear-gradient(to right, white 0%, white 25%, #176993 100%)' }}
      suppressHydrationWarning
    >
      <div className="container mx-auto flex items-center justify-between max-w-full">
        <div className="flex items-center gap-2 select-none cursor-default" aria-label="Logo">
          <img
            src="/SO_logo.png"
            width={500}
            height={200}
            className={clsx('w-[250px] h-auto')}
            alt="Logo"
            draggable={false}
          />
        </div>

        <button
          className="md:hidden flex flex-col justify-center items-center"
          onClick={() => setMenuOpen(!menuOpen)}
          aria-label="Toggle menu"
        >
          <span className={`block h-1 w-6 bg-white my-1 rounded transition-all ${menuOpen ? 'rotate-45 translate-y-2' : ''}`}></span>
          <span className={`block h-1 w-6 bg-white my-1 rounded transition-all ${menuOpen ? 'opacity-0' : ''}`}></span>
          <span className={`block h-1 w-6 bg-white my-1 rounded transition-all ${menuOpen ? '-rotate-45 -translate-y-2' : ''}`}></span>
        </button>

        <ul className={`flex-col md:flex-row md:flex items-center gap-8 absolute md:static top-16 left-0 w-full md:w-auto bg-transparent md:bg-transparent z-50 transition-all duration-300 ${menuOpen ? 'flex' : 'hidden md:flex'}`}>
          {!adminOnly && !isLoggedIn && (
            <li>
              <Link href="/" className="block px-4 py-2 text-white hover:text-yellow-500 font-bold tracking-wide transition-colors duration-200">
                Welcome to Steel Vault
              </Link>
            </li>
          )}
          {isLoggedIn && (
            <>
              <li>
                <span className="block px-4 py-2 text-white font-bold tracking-wide">
                  {`Welcome to Steel Vault${session?.user?.name ? `, ${session.user.name}` : ''}`}
                </span>
              </li>
              <li>
                <button
                  onClick={async () => {
                    const clearAllData = async () => {
                      try {
                        // 1. Clear all cookies (more aggressive approach)
                        try {
                          document.cookie.split(";").forEach((c) => {
                            const eqPos = c.indexOf("=");
                            const name = eqPos > -1 ? c.substr(0, eqPos).trim() : c.trim();
                            // Expire cookie on all possible paths and domains
                            document.cookie = name + '=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/';
                            document.cookie = name + '=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/;domain=' + window.location.hostname;
                            document.cookie = name + '=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/;domain=.' + window.location.hostname;
                          });
                        } catch (e) {}

                        // 2. Clear local/session storage
                        try { localStorage.clear(); } catch {}
                        try { sessionStorage.clear(); } catch {}

                        // 3. Clear Cache Storage API
                        if (typeof caches !== 'undefined') {
                          try {
                            const keys = await caches.keys();
                            await Promise.all(keys.map(k => caches.delete(k)));
                          } catch (e) {}
                        }

                        // 4. Delete IndexedDB databases
                        try {
                          if (indexedDB && indexedDB.databases) {
                            const dbs = await indexedDB.databases();
                            await Promise.all(dbs.map(d => new Promise((res) => {
                              try { 
                                const req = indexedDB.deleteDatabase(d.name);
                                req.onsuccess = () => res();
                                req.onerror = () => res();
                                req.onblocked = () => res();
                              } catch { res(); }
                            })));
                          }
                        } catch (e) {}

                        // 5. Unregister service workers
                        try {
                          if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
                            const regs = await navigator.serviceWorker.getRegistrations();
                            await Promise.all(regs.map(r => r.unregister()));
                          }
                        } catch (e) {}
                      } catch (e) {
                        console.warn('logout: clearAllData failed', e?.message || e);
                      }
                    };

                    try {
                      // 1. Reset all Zustand stores to clear in-memory state
                      try {
                        useClientStore.getState().resetStore();
                        useUserStore.getState().resetStore();
                        useDrawingStore.getState().resetStore();
                        useRoleStore.getState().resetStore();
                        useLoadingStore.getState().resetStore();
                      } catch (e) {
                        console.warn('logout: failed to reset stores', e?.message || e);
                      }

                      // 2. Clear all browser data (cookies, storage, caches)
                      await clearAllData();

                      // 3. Call NextAuth signout endpoint
                      try {
                        await fetch('/api/auth/signout', { 
                          method: 'POST',
                          credentials: 'include',
                          headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' }
                        });
                      } catch (e) {
                        console.warn('logout: /api/auth/signout failed', e?.message || e);
                      }

                      // 4. Call custom logout endpoint to expire cookies
                      try {
                        await fetch('/api/auth/logout', { 
                          method: 'POST',
                          credentials: 'include',
                          headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' }
                        });
                      } catch (e) {
                        console.warn('logout: /api/auth/logout failed', e?.message || e);
                      }

                      // 5. Call next-auth signOut helper (no redirect)
                      try { await signOut({ redirect: false }); } catch (e) {}

                      // 6. Clear data one more time after API calls
                      await clearAllData();

                      // 7. Force a hard reload with cache bypass (Ctrl+F5 equivalent)
                      // This ensures the browser doesn't serve cached pages
                      window.location.replace('/?_=' + Date.now());
                    } catch (err) {
                      // Fallback: aggressive cleanup then hard redirect
                      console.error('logout: error during logout', err);
                      try {
                        useClientStore.getState().resetStore();
                        useUserStore.getState().resetStore();
                        useDrawingStore.getState().resetStore();
                        useRoleStore.getState().resetStore();
                        useLoadingStore.getState().resetStore();
                      } catch {}
                      try { await clearAllData(); } catch {}
                      window.location.replace('/?_=' + Date.now());
                    }
                  }}
                  className="block px-4 py-2 text-white hover:text-blue-300 font-bold rounded transition-colors duration-200"
                >
                  Log Out
                </button>
              </li>
              <li>
                <button
                  onClick={() => setMenuOpen(prev => prev || true) || document.getElementById('contact-modal')?.classList.remove('hidden')}
                  className="block px-4 py-2 text-white hover:text-blue-300 font-bold rounded transition-colors duration-200"
                >
                  Contact us
                </button>
              </li>
            </>
          )}
        </ul>
      </div>
      {/* Contact Modal */}
      <div id="contact-modal" className="hidden fixed inset-0 z-[1000] bg-black/40 flex items-center justify-center">
        <div className="bg-white rounded-md shadow-lg w-[95%] max-w-2xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-lg font-semibold">Contact Us</h3>
            <button
              aria-label="Close contact"
              className="text-gray-500 hover:text-gray-700"
              onClick={() => document.getElementById('contact-modal')?.classList.add('hidden')}
            >
              ✕
            </button>
          </div>
          <div className="space-y-4 text-sm max-h-96 overflow-y-auto pr-2">
            {/* Key Contacts */}
            <div className="space-y-3">
              <div>
                <div className="font-semibold">John Kunch</div>
                <div>Project Director</div>
                <div>Skype: j</div>
                <div>Ph: (+1) 480.734.5384</div>
                <div>Email: <a href="mailto:john@sol-mail.net" className="text-cyan-800 underline">john@sol-mail.net</a></div>
              </div>

              <div>
                <div className="font-semibold">Pankaj Goel</div>
                <div>Managing Partner</div>
                <div>Skype: p</div>
                <div>Ph: (+1) 630.659.7862</div>
                <div>Email: <a href="mailto:pgoel@sol-mail.net" className="text-cyan-800 underline">pgoel@sol-mail.net</a></div>
              </div>

              <div>
                <div className="font-semibold">MK Mishra</div>
                <div>Managing Partner</div>
                <div>Skype: mk_sol</div>
                <div>Ph: (+1) 602.490.0739</div>
                <div>Email: <a href="mailto:mk@sol-mail.net" className="text-cyan-800 underline">mk@sol-mail.net</a></div>
              </div>

              <div>
                <div className="font-semibold">Marieta Tat</div>
                <div>Senior Project Manager</div>
                <div>Skype: marieta.tat1</div>
                <div>Ph: (+1) 864.266.8467</div>
                <div>Email: <a href="mailto:tat@ussol.net" className="text-cyan-800 underline">tat@ussol.net</a></div>
              </div>

              <div>
                <div className="font-semibold">Moti Lal</div>
                <div>Director-Technical</div>
                <div>Skype: moti_lal</div>
                <div>Ph: (+1) 480.409.4389</div>
                <div>Email: <a href="mailto:moti@sol-mail.net" className="text-cyan-800 underline">moti@sol-mail.net</a></div>
              </div>
            </div>

            <hr className="border-gray-200" />

            {/* Offices */}
            <div className="space-y-3">
              <div>
                <div className="font-semibold">US Office 1</div>
                <div>P.O. Box 6504</div>
                <div>Glendale, AZ 85312-6504</div>
                <div>Tel: (+1) 480.734.5384</div>
              </div>

              <div>
                <div className="font-semibold">US Office 2</div>
                <div>1600 N. Randall Rd, Suite 155</div>
                <div>Elgin, IL 60123</div>
                <div>Tel: (+1) 630.659.7862</div>
              </div>

              <div>
                <div className="font-semibold">India Office</div>
                <div>C56A/27, Sector-62</div>
                <div>Noida-201307, Uttar Pradesh</div>
                <div>Tel: (+91) 120.240.0356</div>
                <div>Fax: (+91) 120.240.0355</div>
                <div>Tel (VOIP): (+1) 408.465.5245</div>
                <div>Fax: (+1) 888.791.0181</div>
              </div>
            </div>
          </div>
          <div className="mt-4 flex justify-end">
            <button
              className="px-4 py-1 rounded bg-cyan-800 text-white hover:bg-cyan-900"
              onClick={() => document.getElementById('contact-modal')?.classList.add('hidden')}
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </nav>
  );
};

export default Navbar;
