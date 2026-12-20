import { getApps, initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, inMemoryPersistence, reauthenticateWithPopup, setPersistence, signInWithPopup, signOut } from "firebase/auth";
import { getDatabase } from "firebase/database";
import { getAnalytics, isSupported } from "firebase/analytics";

import firebaseConfig from '../firebase.json';

// Initialize Firebase
const app = initializeApp(firebaseConfig);
isSupported().then((ok) => { if (ok) getAnalytics(app); });

// Initialize Firebase Authentication and get a reference to the service
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

// Initialize Realtime Database and get a reference to the service
export const database = getDatabase(app);

// Auth helper functions
export const logInWithGoogle = () => {
    return signInWithPopup(auth, googleProvider);
};

/** Read-only Gmail access, asked only when the user connects Gmail in Finanzas. */
export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

/**
 * Asks Google for Gmail read access with the same account used in the app and
 * returns the OAuth access token (valid ~1h). Never stored outside this tab.
 */
export const connectGmail = async (): Promise<{ accessToken: string; expiresAt: number }> => {
    const provider = new GoogleAuthProvider();
    provider.addScope(GMAIL_SCOPE);
    const user = auth.currentUser;
    if (user?.email) provider.setCustomParameters({ login_hint: user.email });
    const result = user ? await reauthenticateWithPopup(user, provider) : await signInWithPopup(auth, provider);
    const accessToken = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
    if (!accessToken) throw new Error('Google no devolvió permiso para leer Gmail.');
    return { accessToken, expiresAt: Date.now() + 55 * 60 * 1000 };
};

/**
 * Gmail read access for the Newsletters section, with any Google account (it
 * can differ from the one signed in to Planeao). It runs on a separate
 * Firebase app instance so the main session is never touched, and signs that
 * instance out right away: only the ~1h access token is kept, on this device.
 */
export const connectNewsletterGmail = async (
    hint?: string,
): Promise<{ accessToken: string; expiresAt: number; email: string }> => {
    const secondary = getApps().find(a => a.name === 'newsletters') ?? initializeApp(firebaseConfig, 'newsletters');
    const secondaryAuth = getAuth(secondary);
    await setPersistence(secondaryAuth, inMemoryPersistence);
    const provider = new GoogleAuthProvider();
    provider.addScope(GMAIL_SCOPE);
    provider.setCustomParameters(hint ? { login_hint: hint } : { prompt: 'select_account' });
    const result = await signInWithPopup(secondaryAuth, provider);
    const accessToken = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
    const email = result.user.email ?? '';
    await signOut(secondaryAuth);
    if (!accessToken) throw new Error('Google no devolvió permiso para leer Gmail.');
    return { accessToken, expiresAt: Date.now() + 55 * 60 * 1000, email };
};

/** Read the calendar list and read/write events: what the Calendar page needs. */
export const CALENDAR_SCOPES = [
    'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    'https://www.googleapis.com/auth/calendar.events',
];

/**
 * Google Calendar access with any Google account (it can differ from the one
 * signed in to Planeao), on a separate Firebase app instance so the main
 * session is never touched. Only the ~1h access token is kept, on this device.
 */
export const connectCalendar = async (
    hint?: string,
): Promise<{ accessToken: string; expiresAt: number; email: string }> => {
    const secondary = getApps().find(a => a.name === 'calendar') ?? initializeApp(firebaseConfig, 'calendar');
    const secondaryAuth = getAuth(secondary);
    await setPersistence(secondaryAuth, inMemoryPersistence);
    const provider = new GoogleAuthProvider();
    CALENDAR_SCOPES.forEach(s => provider.addScope(s));
    provider.setCustomParameters(hint ? { login_hint: hint } : { prompt: 'select_account' });
    const result = await signInWithPopup(secondaryAuth, provider);
    const accessToken = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
    const email = result.user.email ?? '';
    await signOut(secondaryAuth);
    if (!accessToken) throw new Error('Google no devolvió permiso para usar Google Calendar.');
    return { accessToken, expiresAt: Date.now() + 55 * 60 * 1000, email };
};

export const logOut = () => {
    return signOut(auth);
};
