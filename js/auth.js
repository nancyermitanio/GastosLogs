/**
 * Authentication Module
 * Handles Firebase Auth (Google + Email/Password) and household management
 */

import { auth, db } from "./firebase-config.js";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  onAuthStateChanged,
  updateProfile
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  doc,
  setDoc,
  getDoc,
  updateDoc
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";
import { STORAGE_KEYS, COLLECTIONS } from "./constants.js";
import { invalidateCategories } from "./categories.js";

const googleProvider = new GoogleAuthProvider();

/**
 * Sign in with email and password
 */
export async function signInWithEmail(email, password) {
  const userCredential = await signInWithEmailAndPassword(auth, email, password);
  return userCredential.user;
}

/**
 * Create new account with email and password
 */
export async function createAccountWithEmail(email, password, displayName) {
  const userCredential = await createUserWithEmailAndPassword(auth, email, password);
  if (displayName) {
    await updateProfile(userCredential.user, { displayName });
  }
  return userCredential.user;
}

/**
 * Sign in with Google
 */
export async function signInWithGoogle() {
  const userCredential = await signInWithPopup(auth, googleProvider);
  return userCredential.user;
}

/**
 * Sign out
 */
export async function signOutUser() {
  await signOut(auth);
  clearLocalStorage();
}

/**
 * Listen for auth state changes
 * @param {Function} callback - Called with (user | null)
 */
export function onAuthChange(callback) {
  return onAuthStateChanged(auth, callback);
}

/**
 * Create a new household
 * @param {string} householdName - Name of the household
 * @param {string} uid - User UID
 * @param {string} userName - User display name
 * @returns {string} householdId
 */
export async function createHousehold(householdName, uid, userName) {
  const householdId = generateHouseholdId();
  const householdRef = doc(db, COLLECTIONS.HOUSEHOLDS, householdId);
  
  await setDoc(householdRef, {
    name: householdName,
    createdBy: uid,
    createdAt: new Date().toISOString(),
    members: {
      [uid]: {
        name: userName,
        role: "owner",
        joinedAt: new Date().toISOString()
      }
    }
  });
  
  // Save user's household membership
  const userRef = doc(db, COLLECTIONS.USERS, uid);
  await setDoc(userRef, {
    householdId,
    householdName,
    displayName: userName,
    role: "owner"
  }, { merge: true });
  
  saveHouseholdToStorage(householdId, householdName, userName);
  return householdId;
}

/**
 * Join an existing household
 * @param {string} householdId - Household ID to join
 * @param {string} uid - User UID
 * @param {string} userName - User display name
 * @returns {boolean} success
 */
export async function joinHousehold(householdId, uid, userName) {
  const householdRef = doc(db, COLLECTIONS.HOUSEHOLDS, householdId);
  const householdSnap = await getDoc(householdRef);
  
  if (!householdSnap.exists()) {
    throw new Error("Household not found. Please check the ID.");
  }
  
  const householdData = householdSnap.data();
  
  // Add user to household members using field path syntax
  await updateDoc(householdRef, {
    [`members.${uid}`]: {
      name: userName,
      role: "member",
      joinedAt: new Date().toISOString()
    }
  });
  
  // Save user's household membership
  const userRef = doc(db, COLLECTIONS.USERS, uid);
  await setDoc(userRef, {
    householdId,
    householdName: householdData.name,
    displayName: userName,
    role: "member"
  }, { merge: true });
  
  saveHouseholdToStorage(householdId, householdData.name, userName);
  return true;
}

/**
 * Get current user's household ID from localStorage
 */
export function getStoredHouseholdId() {
  return localStorage.getItem(STORAGE_KEYS.HOUSEHOLD_ID);
}

/**
 * Get current user's household name from localStorage
 */
export function getStoredHouseholdName() {
  return localStorage.getItem(STORAGE_KEYS.HOUSEHOLD_NAME);
}

/**
 * Get stored user name
 */
export function getStoredUserName() {
  return localStorage.getItem(STORAGE_KEYS.USER_NAME);
}

/**
 * Save household info to localStorage
 */
function saveHouseholdToStorage(householdId, householdName, userName) {
  localStorage.setItem(STORAGE_KEYS.HOUSEHOLD_ID, householdId);
  localStorage.setItem(STORAGE_KEYS.HOUSEHOLD_NAME, householdName);
  localStorage.setItem(STORAGE_KEYS.USER_NAME, userName);
  // Categories are household-scoped; drop any cache from a previous household
  invalidateCategories();
}

/**
 * Clear household info from localStorage
 */
export function clearLocalStorage() {
  localStorage.removeItem(STORAGE_KEYS.HOUSEHOLD_ID);
  localStorage.removeItem(STORAGE_KEYS.HOUSEHOLD_NAME);
  localStorage.removeItem(STORAGE_KEYS.USER_NAME);
  localStorage.removeItem(STORAGE_KEYS.SELECTED_MONTH);
  localStorage.removeItem(STORAGE_KEYS.FILTERS);
  invalidateCategories();
}

/**
 * Generate a short, shareable household ID
 */
function generateHouseholdId() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let result = "";
  for (let i = 0; i < 8; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

/**
 * Get current authenticated user
 */
export function getCurrentUser() {
  return auth.currentUser;
}