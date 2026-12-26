/* Diamond Falcon Fire Management — phone notifications in the website (Firebase Cloud Messaging).
   Shows the schedule messages when the website is closed; tapping one opens the schedule. */
self.window = self;
importScripts('vendor/firebase-app-compat.js', 'vendor/firebase-messaging-compat.js', 'js/firebase-config.js');
if (self.DF_FB_CONFIG) { firebase.initializeApp(self.DF_FB_CONFIG); firebase.messaging(); }
