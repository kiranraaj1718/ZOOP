/**
 * Tamil texts, keyed by the English text (add-tamil-and-driver-mode). DRAFT: written without a native-speaker
 * review. docs/26-tamil-review.md lists every entry for the review; reviewed entries are recorded there.
 * "{name}" parts are filled in by t(); keep them unchanged in a translation.
 */
export default {
  // Shared buttons and labels
  Cancel: 'ரத்து',
  OK: 'சரி',
  Send: 'அனுப்பு',
  Save: 'சேமி',
  Back: 'பின் செல்',
  Emergency: 'அவசரம்',

  // Trip and tracking states (utils/labels.js)
  Scheduled: 'திட்டமிடப்பட்டது',
  Ready: 'தயார்',
  'In progress': 'நடைபெறுகிறது',
  Interrupted: 'இடைநிறுத்தப்பட்டது',
  Completed: 'நிறைவடைந்தது',
  Cancelled: 'ரத்து செய்யப்பட்டது',
  'Closed by the office': 'அலுவலகத்தால் மூடப்பட்டது',
  Ended: 'முடிந்தது',
  'Not started': 'தொடங்கவில்லை',
  Live: 'நேரலை',
  'Update delayed': 'புதுப்பிப்பு தாமதம்',
  'GPS signal lost': 'GPS சமிக்ஞை இல்லை',
  'No connection': 'இணைப்பு இல்லை',
  'Waiting for GPS': 'GPS-க்காகக் காத்திருக்கிறது',
  Morning: 'காலை',
  Evening: 'மாலை',
  'Morning pickup': 'காலை அழைத்துச் செல்லுதல்',
  'Evening drop-off': 'மாலை இறக்கி விடுதல்',
  Available: 'பணியில் உள்ளார்',
  'Not available': 'பணியில் இல்லை',
  'At the stop': 'நிறுத்தத்தில்',
  Passed: 'கடந்தது',
  Skipped: 'தவிர்க்கப்பட்டது',
  Left: 'புறப்பட்டது',
  Ahead: 'வரவிருக்கிறது',
  Estimate: 'கணிப்பு',
  'Estimate from an older position': 'பழைய இடத்திலிருந்து கணிப்பு',
  'Estimate, bus away from the route': 'கணிப்பு, பேருந்து வழித்தடத்தில் இல்லை',
  'No estimate possible': 'கணிக்க முடியவில்லை',
  Breakdown: 'பழுது',
  Accident: 'விபத்து',
  'Medical emergency': 'மருத்துவ அவசரம்',
  'Heavy traffic': 'கடும் போக்குவரத்து நெரிசல்',
  'Road closed': 'சாலை மூடப்பட்டுள்ளது',
  'Something else': 'வேறு ஏதாவது',

  // Driver home (components/DriverHome.svelte)
  "Today's trips": 'இன்றைய பயணங்கள்',
  'You have no trip today.': 'இன்று உங்களுக்குப் பயணம் இல்லை.',
  'Previous trips': 'முந்தைய பயணங்கள்',
  'Your routes': 'உங்கள் வழித்தடங்கள்',
  '{count} locations': '{count} இடங்கள்',
  'You are not planned for a route.': 'உங்களுக்கு எந்த வழித்தடமும் திட்டமிடப்படவில்லை.',
  'These are planned times. Trips of today appear above.': 'இவை திட்டமிட்ட நேரங்கள். இன்றைய பயணங்கள் மேலே காட்டப்படும்.',
  'Your bus': 'உங்கள் பேருந்து',
  'No bus is assigned to you.': 'உங்களுக்குப் பேருந்து ஒதுக்கப்படவில்லை.',
  'Driving licence': 'ஓட்டுநர் உரிமம்',
  Number: 'எண்',
  'Valid until': 'செல்லுபடியாகும் நாள் வரை',
  '(expired)': '(காலாவதியானது)',
  '(expires soon)': '(விரைவில் காலாவதியாகும்)',
  'The transport office keeps these details. Please tell them if something is wrong.':
    'இந்த விவரங்களைப் போக்குவரத்து அலுவலகம் பராமரிக்கிறது. ஏதேனும் தவறு இருந்தால் அவர்களிடம் தெரிவியுங்கள்.',
  'Your driver details are missing': 'உங்கள் ஓட்டுநர் விவரங்கள் இல்லை',
  'Please ask the transport office to add them.': 'அவற்றைச் சேர்க்கப் போக்குவரத்து அலுவலகத்தைக் கேளுங்கள்.',
  '{from} to {to}': '{from} முதல் {to} வரை',
  'from {date}': '{date} முதல்',
  'until {date}': '{date} வரை',

  // Driver trip (pages/DriverTripPage.svelte)
  'Back to my trips': 'என் பயணங்களுக்குத் திரும்பு',
  'Starts at {time} with {count} students. Check the bus, then confirm.':
    '{time} மணிக்கு {count} மாணவர்களுடன் தொடங்கும். பேருந்தைச் சரிபார்த்து உறுதிப்படுத்துங்கள்.',
  'Your position is shared only while the trip runs. The app will ask for permission.':
    'பயணம் நடக்கும்போது மட்டுமே உங்கள் இருப்பிடம் பகிரப்படும். செயலி அனுமதி கேட்கும்.',
  'Your position is shared only while the trip runs. The browser will ask for permission.':
    'பயணம் நடக்கும்போது மட்டுமே உங்கள் இருப்பிடம் பகிரப்படும். உலாவி அனுமதி கேட்கும்.',
  'The bus is ready': 'பேருந்து தயார்',
  'Start when the bus leaves for its first stop.': 'பேருந்து முதல் நிறுத்தத்துக்குப் புறப்படும்போது தொடங்குங்கள்.',
  'Start trip': 'பயணத்தைத் தொடங்கு',
  'Position sharing': 'இருப்பிடப் பகிர்வு',
  '{count} positions waiting to be sent': '{count} இருப்பிடங்கள் அனுப்பக் காத்திருக்கின்றன',
  'No connection to the office. Positions are kept on this phone and sent later.':
    'அலுவலகத்துடன் இணைப்பு இல்லை. இருப்பிடங்கள் இந்தத் தொலைபேசியில் வைக்கப்பட்டுப் பின்னர் அனுப்பப்படும்.',
  '{count} old positions had to be dropped.': '{count} பழைய இருப்பிடங்கள் நீக்கப்பட வேண்டியிருந்தது.',
  'Sharing goes on with the screen locked, as long as the notification "Bell: trip running" is shown.':
    '"Bell: trip running" என்ற அறிவிப்பு தெரியும் வரை, திரை பூட்டப்பட்டிருந்தாலும் பகிர்வு தொடரும்.',
  'Keep this page open and the screen on: a locked phone stops sharing.':
    'இந்தப் பக்கத்தைத் திறந்து, திரையை இயக்கத்தில் வைத்திருங்கள்: பூட்டிய தொலைபேசி பகிர்வை நிறுத்தும்.',
  'Open app settings': 'செயலி அமைப்புகளைத் திற',
  'Next stop': 'அடுத்த நிறுத்தம்',
  'Planned {time}': 'திட்டமிட்டது {time}',
  'about {time}': 'சுமார் {time}',
  '{count} students': '{count} மாணவர்கள்',
  'Arrived at school': 'பள்ளியை அடைந்தேன்',
  'Arrived at stop': 'நிறுத்தத்தை அடைந்தேன்',
  'Leaving now': 'இப்போது புறப்படுகிறேன்',
  'Skip this stop': 'இந்த நிறுத்தத்தைத் தவிர்',
  'The trip is interrupted: {reason}. Resume when the bus can go on. The office can end the trip.':
    'பயணம் இடைநிறுத்தப்பட்டுள்ளது: {reason}. பேருந்து தொடர முடிந்ததும் மீண்டும் தொடங்குங்கள். அலுவலகம் பயணத்தை முடிக்கலாம்.',
  'Resume trip': 'பயணத்தை மீண்டும் தொடங்கு',
  'Reports are hidden while the bus is moving. Stop safely first.':
    'பேருந்து ஓடும்போது புகார் பொத்தான்கள் மறைக்கப்படும். முதலில் பாதுகாப்பாக நிறுத்துங்கள்.',
  'Report a problem': 'பிரச்சினையைத் தெரிவி',
  'Report a delay': 'தாமதத்தைத் தெரிவி',
  'Interrupt trip': 'பயணத்தை இடைநிறுத்து',
  'Complete trip': 'பயணத்தை முடி',
  'Closed by the transport office ({name}): this trip was not completed.':
    'போக்குவரத்து அலுவலகம் ({name}) மூடியது: இந்தப் பயணம் நிறைவடையவில்லை.',
  'Closed by the transport office: this trip was not completed.': 'போக்குவரத்து அலுவலகம் மூடியது: இந்தப் பயணம் நிறைவடையவில்லை.',
  'Completed at {time}.': '{time} மணிக்கு நிறைவடைந்தது.',
  'Cancelled at {time}.': '{time} மணிக்கு ரத்து செய்யப்பட்டது.',
  'Completed.': 'நிறைவடைந்தது.',
  'Cancelled.': 'ரத்து செய்யப்பட்டது.',
  'Started at {time}.': '{time} மணிக்குத் தொடங்கியது.',
  'Your position is no longer shared.': 'உங்கள் இருப்பிடம் இனி பகிரப்படவில்லை.',
  'Closed by the office ({name}): not every child had a drop-off.':
    'அலுவலகம் ({name}) மூடியது: எல்லாக் குழந்தைகளும் இறங்கியதாகப் பதிவு இல்லை.',
  Stops: 'நிறுத்தங்கள்',
  Students: 'மாணவர்கள்',
  'Times marked "Estimated" are estimates.': '"Estimated" எனக் குறிக்கப்பட்ட நேரங்கள் கணிப்புகள்.',
  'Route map': 'வழித்தட வரைபடம்',
  'Last position {ago}.': 'கடைசி இருப்பிடம் {ago}.',
  'Loading the map…': 'வரைபடம் ஏற்றப்படுகிறது…',
  'Interrupt the trip': 'பயணத்தை இடைநிறுத்து',
  'Complete the trip': 'பயணத்தை முடி',
  'Every child must be accounted for': 'ஒவ்வொரு குழந்தையின் நிலையும் பதிவாக வேண்டும்',
  Interrupt: 'இடைநிறுத்து',
  Complete: 'முடி',
  Skip: 'தவிர்',
  'Try to complete again': 'மீண்டும் முடிக்க முயல்',
  'Position sharing ends. Stops not confirmed stay as they are.':
    'இருப்பிடப் பகிர்வு முடியும். உறுதிப்படுத்தாத நிறுத்தங்கள் அப்படியே இருக்கும்.',
  'Complete anyway and discard the positions not sent yet': 'அனுப்பாத இருப்பிடங்களை நீக்கிவிட்டு முடி',
  'The positions still on this phone are cleared. Attendance is never discarded.':
    'இந்தத் தொலைபேசியில் உள்ள இருப்பிடங்கள் அழிக்கப்படும். வருகைப் பதிவு ஒருபோதும் நீக்கப்படாது.',
  'These children got on the bus and have no drop-off. For each child, say what happened.':
    'இந்தக் குழந்தைகள் பேருந்தில் ஏறினர், இறங்கியதாகப் பதிவு இல்லை. ஒவ்வொரு குழந்தைக்கும் என்ன நடந்தது எனத் தெரிவியுங்கள்.',
  'Marked as got off.': 'இறங்கியதாகப் பதிவு செய்யப்பட்டது.',
  'The office was alerted. Keep the child with you and wait for the office.':
    'அலுவலகத்துக்கு எச்சரிக்கை அனுப்பப்பட்டது. குழந்தையை உங்களுடன் வைத்து அலுவலகத்துக்காகக் காத்திருங்கள்.',
  'Got off': 'இறங்கினார்',
  'Still on the bus': 'இன்னும் பேருந்தில் உள்ளார்',
  'Only the transport office can close a trip with a child not accounted for.':
    'நிலை பதிவாகாத குழந்தை உள்ள பயணத்தைப் போக்குவரத்து அலுவலகம் மட்டுமே மூட முடியும்.',
  'Minutes late': 'தாமத நிமிடங்கள்',
  Reason: 'காரணம்',
  'What happened': 'என்ன நடந்தது',
  Details: 'விவரங்கள்',
  'The bus cannot go on: interrupt the trip': 'பேருந்து தொடர முடியாது: பயணத்தை இடைநிறுத்து',
  'The delay was reported.': 'தாமதம் தெரிவிக்கப்பட்டது.',
  'The report was sent to the office.': 'புகார் அலுவலகத்துக்கு அனுப்பப்பட்டது.',
  'Looking for your position…': 'உங்கள் இருப்பிடத்தைத் தேடுகிறது…',
  'Your position is being shared.': 'உங்கள் இருப்பிடம் பகிரப்படுகிறது.',
  'Location is blocked. Open the app settings and allow location, or the office cannot see the bus.':
    'இருப்பிடம் தடுக்கப்பட்டுள்ளது. செயலி அமைப்புகளில் இருப்பிடத்தை அனுமதியுங்கள்; இல்லையெனில் அலுவலகம் பேருந்தைப் பார்க்க முடியாது.',
  'Location is blocked. Allow it for this site in the browser settings, or the office cannot see the bus.':
    'இருப்பிடம் தடுக்கப்பட்டுள்ளது. உலாவி அமைப்புகளில் இந்தத் தளத்துக்கு அனுமதியுங்கள்; இல்லையெனில் அலுவலகம் பேருந்தைப் பார்க்க முடியாது.',
  'This phone cannot find its position at the moment.': 'இந்தத் தொலைபேசியால் இப்போது இருப்பிடத்தைக் கண்டறிய முடியவில்லை.',
  'The position is not precise. Stay in the open if you can.': 'இருப்பிடம் துல்லியமாக இல்லை. முடிந்தால் திறந்த வெளியில் இருங்கள்.',
  'Waiting for the GPS…': 'GPS-க்காகக் காத்திருக்கிறது…',
  'Location is not allowed for Bell Driver. Open app settings, allow location, then try again.':
    'Bell Driver-க்கு இருப்பிட அனுமதி இல்லை. செயலி அமைப்புகளில் அனுமதித்துவிட்டு மீண்டும் முயலுங்கள்.',
  'Location is blocked for this site. Allow it in the browser settings, then try again.':
    'இந்தத் தளத்துக்கு இருப்பிடம் தடுக்கப்பட்டுள்ளது. உலாவி அமைப்புகளில் அனுமதித்துவிட்டு மீண்டும் முயலுங்கள்.',
  'Your location is only approximate. Open app settings and turn on Precise location.':
    'உங்கள் இருப்பிடம் தோராயமாக மட்டுமே உள்ளது. செயலி அமைப்புகளில் "துல்லியமான இருப்பிடம்" என்பதை இயக்குங்கள்.',
  'Your location is only approximate. Turn on precise location for this browser.':
    'உங்கள் இருப்பிடம் தோராயமாக மட்டுமே உள்ளது. இந்த உலாவிக்குத் துல்லியமான இருப்பிடத்தை இயக்குங்கள்.',
  'Could not verify your GPS signal yet. Check that device location is turned on.':
    'உங்கள் GPS சமிக்ஞையை இன்னும் சரிபார்க்க முடியவில்லை. தொலைபேசியில் இருப்பிடம் இயக்கத்தில் உள்ளதா எனப் பாருங்கள்.',
  '{left} positions could not be sent yet. Wait for the connection, or complete anyway.':
    '{left} இருப்பிடங்கள் இன்னும் அனுப்பப்படவில்லை. இணைப்புக்காகக் காத்திருங்கள், அல்லது அப்படியே முடியுங்கள்.',
  '{count} attendance updates are still on this phone. Connect to the internet so they are sent, then complete the trip.':
    '{count} வருகைப் பதிவுகள் இன்னும் இந்தத் தொலைபேசியில் உள்ளன. அவை அனுப்பப்பட இணையத்துடன் இணைத்து, பிறகு பயணத்தை முடியுங்கள்.',

  // Phone setup (components/PhoneSetup.svelte)
  'Phone setup for sharing the bus location': 'பேருந்தின் இருப்பிடத்தைப் பகிரத் தொலைபேசி அமைப்பு',
  'Location: allow it while using the app, with precise location on.':
    'இருப்பிடம்: "செயலியைப் பயன்படுத்தும்போது" அனுமதியுங்கள், துல்லியமான இருப்பிடத்தை இயக்குங்கள்.',
  'Notifications: allow them. The notice "Bell: trip running" shows that sharing is on.':
    'அறிவிப்புகள்: அனுமதியுங்கள். "Bell: trip running" என்ற அறிவிப்பு பகிர்வு இயக்கத்தில் உள்ளதைக் காட்டும்.',
  'Battery: set Bell Driver to Unrestricted (Settings → Apps → Bell Driver → Battery). On Xiaomi, Redmi and Poco also turn on Autostart; on Oppo, Realme and Vivo allow background activity.':
    'பேட்டரி: Bell Driver-ஐ "கட்டுப்பாடற்றது" (Unrestricted) என அமையுங்கள் (Settings → Apps → Bell Driver → Battery). Xiaomi, Redmi, Poco-வில் Autostart-ஐயும் இயக்குங்கள்; Oppo, Realme, Vivo-வில் பின்னணிச் செயல்பாட்டை அனுமதியுங்கள்.',
  'Do not close the app from the recent apps list during a trip: that ends the sharing.':
    'பயணத்தின்போது சமீபத்திய செயலிகள் பட்டியலிலிருந்து செயலியை மூட வேண்டாம்: அது பகிர்வை நிறுத்திவிடும்.',

  // SOS (components/SosButton.svelte)
  'Sending SOS…': 'SOS அனுப்பப்படுகிறது…',
  'Press and hold for 2 seconds. Bell alerts the transport office as soon as this phone has a connection.':
    '2 விநாடிகள் அழுத்திப் பிடியுங்கள். தொலைபேசிக்கு இணைப்பு கிடைத்தவுடன் Bell போக்குவரத்து அலுவலகத்தை எச்சரிக்கும்.',
  'SOS NOT SENT. Nobody has been contacted yet. It is kept on this phone and sent when the connection returns. Call now:':
    'SOS அனுப்பப்படவில்லை. இதுவரை யாரையும் தொடர்புகொள்ளவில்லை. இது இந்தத் தொலைபேசியில் வைக்கப்பட்டு, இணைப்பு திரும்பியதும் அனுப்பப்படும். இப்போதே அழையுங்கள்:',
  'SOS progress': 'SOS நிலை',
  'Received by Bell at {time}.': '{time} மணிக்கு Bell பெற்றது.',
  'Reached {reached} of {told} office people.': 'அலுவலகத்தில் {told} பேரில் {reached} பேருக்குச் சென்றடைந்தது.',
  'Nobody in the office has been reached.': 'அலுவலகத்தில் யாருக்கும் சென்றடையவில்லை.',
  'Being delivered to {told} office people.': 'அலுவலகத்தில் {told} பேருக்கு அனுப்பப்படுகிறது.',
  'Being delivered to the office people.': 'அலுவலகப் பணியாளர்களுக்கு அனுப்பப்படுகிறது.',
  '{name} is handling it ({time}).': '{name} இதைக் கவனித்து வருகிறார் ({time}).',
  'The office': 'அலுவலகம்',
  'Nobody has answered yet.': 'இதுவரை யாரும் பதிலளிக்கவில்லை.',
  'Call now:': 'இப்போதே அழையுங்கள்:',
  'If you are in danger, call 112 now. Do not wait.': 'ஆபத்தில் இருந்தால், இப்போதே 112-ஐ அழையுங்கள். காத்திருக்க வேண்டாம்.',
  'Call 112': '112-ஐ அழை',
  'Call the office': 'அலுவலகத்தை அழை',
  'If you need help, call 112.': 'உதவி தேவைப்பட்டால் 112-ஐ அழையுங்கள்.',
  // Menu (routes.js), header and account (layouts/AppLayout.svelte, pages/AccountPage.svelte)
  Home: 'முகப்பு',
  'My trips': 'என் பயணங்கள்',
  'Live Tracking': 'நேரலைக் கண்காணிப்பு',
  'My Children': 'என் குழந்தைகள்',
  Children: 'குழந்தைகள்',
  Concerns: 'கவலைகள்',
  Settings: 'அமைப்புகள்',
  Schedule: 'அட்டவணை',
  History: 'வரலாறு',
  'Records & Privacy': 'பதிவுகள் மற்றும் தனியுரிமை',
  'My Bus & Live Tracking': 'என் பேருந்து மற்றும் நேரலை',
  'My Bus & Live': 'என் பேருந்து மற்றும் நேரலை',
  Attendance: 'வருகை',
  Dashboard: 'கட்டுப்பாட்டுப் பலகை',
  'Simulated data': 'மாதிரித் தரவு',
  'Account menu for': 'கணக்கு மெனு:',
  'My account': 'என் கணக்கு',
  Profile: 'சுயவிவரம்',
  'Log out': 'வெளியேறு',
  'You are still logged in.': 'நீங்கள் இன்னும் உள்நுழைந்துள்ளீர்கள்.',
  Language: 'மொழி',
  'The screens and your notifications use this language.': 'திரைகளும் உங்கள் அறிவிப்புகளும் இந்த மொழியில் இருக்கும்.',
  'Tamil texts are a draft and are being checked.': 'தமிழ் உரைகள் வரைவு நிலையில் உள்ளன; சரிபார்க்கப்பட்டு வருகின்றன.',
  Name: 'பெயர்',
  'Phone (optional)': 'தொலைபேசி (விருப்பத்தேர்வு)',
  'Your profile is saved.': 'உங்கள் சுயவிவரம் சேமிக்கப்பட்டது.',
  'Save profile': 'சுயவிவரத்தைச் சேமி',
  'Your email address and role can be changed by an administrator.':
    'உங்கள் மின்னஞ்சல் முகவரியையும் பணிப்பங்கையும் நிர்வாகி மட்டுமே மாற்ற முடியும்.',
  'Change password': 'கடவுச்சொல்லை மாற்று',
  'Your password is changed. Your other sessions have ended.': 'உங்கள் கடவுச்சொல் மாற்றப்பட்டது. உங்கள் மற்ற அமர்வுகள் முடிக்கப்பட்டன.',
  'Where you are logged in': 'நீங்கள் உள்நுழைந்துள்ள இடங்கள்',
  'Recent activity': 'சமீபத்திய செயல்பாடு',

  // Login (pages/LoginPage.svelte)
  'Log in': 'உள்நுழை',
  'Enter your code': 'உங்கள் குறியீட்டை உள்ளிடுங்கள்',
  'Reset your password': 'உங்கள் கடவுச்சொல்லை மாற்றுங்கள்',
  Email: 'மின்னஞ்சல்',
  'Email or username': 'மின்னஞ்சல் அல்லது பயனர்பெயர்',
  'Show {name}': '{name} காட்டு',
  Show: 'காட்டு',
  Hide: 'மறை',
  Password: 'கடவுச்சொல்',
  'Use simulated data (for demonstrations)': 'மாதிரித் தரவைப் பயன்படுத்து (செயல்விளக்கத்துக்கு)',
  'Forgot your password?': 'கடவுச்சொல் மறந்துவிட்டதா?',
  "No account yet? Ask your school's transport office.": 'இன்னும் கணக்கு இல்லையா? உங்கள் பள்ளியின் போக்குவரத்து அலுவலகத்தைக் கேளுங்கள்.',
  "Forgot your password, or no account yet? Ask your school's transport office.":
    'கடவுச்சொல் மறந்துவிட்டதா, அல்லது இன்னும் கணக்கு இல்லையா? உங்கள் பள்ளியின் போக்குவரத்து அலுவலகத்தைக் கேளுங்கள்.',
  'If this address belongs to a school office account, a link is on its way. It works for 30 minutes.':
    'இந்த முகவரி பள்ளி அலுவலகக் கணக்குக்கு உரியதெனில், இணைப்பு அனுப்பப்படுகிறது. அது 30 நிமிடங்கள் செல்லுபடியாகும்.',
  "Parents, students and drivers: your school's transport office gives you a new link. Nothing changes until the link is used.":
    'பெற்றோர், மாணவர், ஓட்டுநர்: உங்கள் பள்ளியின் போக்குவரத்து அலுவலகம் புதிய இணைப்பைத் தரும். இணைப்பைப் பயன்படுத்தும் வரை எதுவும் மாறாது.',
  'Back to log in': 'உள்நுழைவுக்குத் திரும்பு',
  'Type the email address of your account. Office staff get a link by email.':
    'உங்கள் கணக்கின் மின்னஞ்சல் முகவரியை உள்ளிடுங்கள். அலுவலகப் பணியாளர்களுக்கு மின்னஞ்சலில் இணைப்பு வரும்.',
  'Send the link': 'இணைப்பை அனுப்பு',
  'Type one of your recovery codes. Each code works once.':
    'உங்கள் மீட்புக் குறியீடுகளில் ஒன்றை உள்ளிடுங்கள். ஒவ்வொரு குறியீடும் ஒருமுறை மட்டுமே செயல்படும்.',
  'Open the authenticator app on your phone and type the 6-digit code shown for School Transport.':
    'உங்கள் தொலைபேசியில் அங்கீகரிப்புச் செயலியைத் திறந்து, School Transport-க்குக் காட்டப்படும் 6 இலக்கக் குறியீட்டை உள்ளிடுங்கள்.',
  Continue: 'தொடர்',
  'Use the code from the app': 'செயலியின் குறியீட்டைப் பயன்படுத்து',
  'Lost your phone? Use a recovery code': 'தொலைபேசி தொலைந்ததா? மீட்புக் குறியீட்டைப் பயன்படுத்துங்கள்',
};
