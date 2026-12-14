/**
 * Firebase Configuration - Replace with your actual Firebase project config
 * Get these values from Firebase Console > Project Settings > General > Your apps > Web app
 */
export const firebaseConfig = {
  apiKey: "AIzaSyCkMN-XSDD5cfDZfejQvRq-toihrT_EKXI",
  authDomain: "gastoslog-tracker.firebaseapp.com",
  projectId: "gastoslog-tracker",
  storageBucket: "gastoslog-tracker.firebasestorage.app",
  messagingSenderId: "672154633979",
  appId: "1:672154633979:web:5f661aa208e7f645ad125e"
};

/**
 * Initialize Firebase with offline persistence (IndexedDB)
 * This enables local caching to minimize Firestore reads
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

export const app = initializeApp(firebaseConfig);

export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager()
  })
});

export const auth = getAuth(app);