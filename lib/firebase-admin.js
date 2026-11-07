const fs = require('fs');
const path = require('path');

function findServiceAccountPath() {
    const configuredPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (configuredPath) {
        return path.resolve(configuredPath);
    }

    const serviceAccountDir = path.join(__dirname, '..', 'serviceaccount');
    let candidates = [];
    try {
        candidates = fs
            .readdirSync(serviceAccountDir, { withFileTypes: true })
            .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.json'))
            .map((entry) => path.join(serviceAccountDir, entry.name));
    } catch (error) {
        if (error.code !== 'ENOENT') {
            throw error;
        }
    }

    if (candidates.length !== 1) {
        throw new Error(
            'Set GOOGLE_APPLICATION_CREDENTIALS to a service-account JSON file, or place exactly one JSON key in serviceaccount/.'
        );
    }
    return candidates[0];
}

function getFirebaseServices() {
    const { getApps, initializeApp, cert } = require('firebase-admin/app');
    const { getAuth } = require('firebase-admin/auth');
    const { getFirestore } = require('firebase-admin/firestore');

    let app = getApps()[0];
    if (!app) {
        const credentialPath = findServiceAccountPath();
        const serviceAccount = JSON.parse(fs.readFileSync(credentialPath, 'utf8'));
        app = initializeApp({
            credential: cert(serviceAccount),
            projectId: process.env.FIREBASE_PROJECT_ID || serviceAccount.project_id
        });
    }

    return {
        auth: getAuth(app),
        db: getFirestore(app)
    };
}

module.exports = { findServiceAccountPath, getFirebaseServices };
