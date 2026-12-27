/**
 * Tamil texts added in the final application development of 26 December 2026 (GPS trust, solver reporting, traffic
 * profiles and the other Window 1 changes). DRAFT, like ta.js: written without a native-speaker review; the review
 * list of docs/26-tamil-review.md includes them. Kept apart from ta.js, which takes them in, so that changes to ta.js
 * made in parallel merge without conflicts. "{name}" parts are filled in by t(); keep them unchanged.
 */
export default {
  'Offline – as of {time}': 'இணைப்பு இல்லை – {time} நிலவரப்படி',
  'Read only. Updates will resume automatically.': 'பார்க்க மட்டும். இணைப்பு திரும்பியதும் தானாகப் புதுப்பிக்கப்படும்.',
  'Last seen {time}': 'கடைசியாகக் காணப்பட்டது {time}',
  // Route optimisation: how the solver's run ended (OR-Tools statuses)
  'Proven to be the shortest possible plan.': 'இது சாத்தியமான மிகக் குறுகிய திட்டம் என நிரூபிக்கப்பட்டது.',
  'The search ended by itself. This is the best plan found; it is not proven to be the shortest possible.':
    'தேடல் தானாக முடிந்தது. இது கிடைத்த சிறந்த திட்டம்; இது மிகக் குறுகியது என நிரூபிக்கப்படவில்லை.',
  'Stopped at the time limit. This is the best plan found in that time; it is not proven to be the shortest possible.':
    'நேர வரம்பில் நிறுத்தப்பட்டது. அந்த நேரத்தில் கிடைத்த சிறந்த திட்டம் இது; இது மிகக் குறுகியது என நிரூபிக்கப்படவில்லை.',
  'Stopped at the time limit without a plan that places everyone.': 'அனைவருக்கும் இடம் தரும் திட்டம் இல்லாமல் நேர வரம்பில் நிறுத்தப்பட்டது.',
  'Proven infeasible before or during the search.': 'தேடலுக்கு முன் அல்லது தேடலின் போது சாத்தியமற்றது என நிரூபிக்கப்பட்டது.',
  'The solver stopped without a plan before its time limit. This does not prove that none exists.':
    'நேர வரம்பிற்கு முன்பே தீர்வி திட்டம் இல்லாமல் நின்றது. திட்டமே இல்லை என்று இது நிரூபிக்கவில்லை.',
  'First plan from the {strategy} strategy.': '{strategy} உத்தியிலிருந்து முதல் திட்டம்.',
  'Solver searches ({count})': 'தீர்வித் தேடல்கள் ({count})',
  'time limit': 'நேர வரம்பு',
  'plan found': 'திட்டம் கிடைத்தது',
  'same plan as an earlier search': 'முந்தைய தேடலின் அதே திட்டம்',
  'left students out': 'மாணவர்கள் விடுபட்டனர்',
  'no plan': 'திட்டம் இல்லை',
  'This optimisation found no valid plan, so the routes in force stay as they are.':
    'இந்த உகப்பாக்கத்தில் செல்லுபடியான திட்டம் கிடைக்கவில்லை, எனவே நடைமுறையில் உள்ள வழித்தடங்கள் அப்படியே இருக்கும்.',

  // Traffic-aware optimisation (trafficProfile.js) and the stored road matrix
  'Traffic: from {trips} completed trips of this direction in the last {days} days, buses needed {percent}% more time than the road network gives. Bus buffers below that were raised to it, and are published so.':
    'போக்குவரத்து: கடந்த {days} நாட்களில் இந்தத் திசையில் முடிந்த {trips} பயணங்களில், சாலை வலையமைப்பு தரும் நேரத்தை விட பேருந்துகளுக்கு {percent}% கூடுதல் நேரம் தேவைப்பட்டது. அதை விடக் குறைவான பேருந்து இடைவெளிகள் அதற்கு உயர்த்தப்பட்டு, அவ்வாறே வெளியிடப்படுகின்றன.',
  'Traffic: {trips} of the {needed} completed trips needed to learn from. Planned with the road network times and each bus buffer.':
    'போக்குவரத்து: கற்றுக்கொள்ளத் தேவையான {needed} முடிந்த பயணங்களில் {trips} மட்டுமே உள்ளன. சாலை வலையமைப்பு நேரங்களும் ஒவ்வொரு பேருந்தின் இடைவெளியும் கொண்டு திட்டமிடப்பட்டது.',
  'Road times from a stored copy of the road network answer of {date}: the road network did not answer.':
    'சாலை நேரங்கள் {date} அன்று சேமிக்கப்பட்ட சாலை வலையமைப்புப் பதிலின் நகலிலிருந்து: சாலை வலையமைப்பு பதிலளிக்கவில்லை.',

  // ETA model look-ahead (etaHorizon.js)
  'Used for every stop: in its test it is better than the baseline at every time remaining.':
    'ஒவ்வொரு நிறுத்தத்திற்கும் பயன்படுகிறது: அதன் சோதனையில் மீதமுள்ள எல்லா நேரங்களிலும் அடிப்படை முறையை விட இது சிறந்தது.',
  'Used up to {minutes} min ahead. Further stops keep the baseline, because in its test this model is not better there.':
    '{minutes} நிமிடம் முன்னால் வரை பயன்படுகிறது. அதற்கு அப்பாலுள்ள நிறுத்தங்களுக்கு அடிப்படை முறையே தொடர்கிறது, ஏனெனில் அதன் சோதனையில் அங்கு இந்த மாதிரி சிறந்ததல்ல.',

  // GPS trust (gpsTrust.js): positions that are not shown as the bus's live position
  'Location not trusted': 'இருப்பிடம் நம்பத்தகுந்ததல்ல',
  'Location trusted again': 'இருப்பிடம் மீண்டும் நம்பத்தகுந்தது',
  'Families see the last trusted position, with its age.': 'குடும்பத்தினர் கடைசியாக நம்பப்பட்ட இருப்பிடத்தை, அதன் நேரத்துடன் பார்க்கிறார்கள்.',
  'The phone marks its location as simulated (mock location)': 'தொலைபேசி தன் இருப்பிடத்தைப் போலியானது (மாக் இருப்பிடம்) எனக் குறிக்கிறது',
  'The same exact position repeats while the phone reports driving':
    'தொலைபேசி வாகனம் ஓடுவதாகக் காட்டும்போது அதே இருப்பிடம் மீண்டும் மீண்டும் வருகிறது',
  'Waiting for clean positions before trusting them again': 'மீண்டும் நம்புவதற்கு முன் சரியான இருப்பிடங்களுக்காகக் காத்திருக்கிறது',

  // Tracking that stays unreliable, told to the school's responders (school safety settings)
  'Tracking still unreliable': 'கண்காணிப்பு இன்னும் நம்பகமற்றது',
  'Untrusted GPS: tell the responders after (minutes)': 'நம்பகமற்ற GPS: இத்தனை நிமிடங்களுக்குப் பின் பொறுப்பாளர்களுக்குத் தெரிவிக்கவும்',
  'Positions not trusted (mock location, frozen position) for this long. The first notice goes to the office at once.':
    'இவ்வளவு நேரம் இருப்பிடங்கள் நம்பகமற்றவை (போலி இருப்பிடம், உறைந்த நிலை). முதல் அறிவிப்பு உடனே அலுவலகத்திற்குச் செல்லும்.',
  'No GPS or phone offline: tell the responders after (minutes)':
    'GPS இல்லை அல்லது தொலைபேசி இணைப்பில் இல்லை: இத்தனை நிமிடங்களுக்குப் பின் பொறுப்பாளர்களுக்குத் தெரிவிக்கவும்',
  'GPS lost or the phone offline for this long in total.': 'மொத்தம் இவ்வளவு நேரம் GPS இல்லை அல்லது தொலைபேசி இணைப்பில் இல்லை.',

  // Automatic and manual notifications (add-manual-notifications)
  'Notification sent to {count} recipients.': '{count} பெறுநர்களுக்கு அறிவிப்பு அனுப்பப்பட்டது.',
  'Already told: {count}.': 'ஏற்கெனவே தெரிவிக்கப்பட்டது: {count}.',
  'Already told: {count}': 'ஏற்கெனவே தெரிவிக்கப்பட்டது: {count}',
  'Send notification': 'அறிவிப்பு அனுப்பு',
  'Confirm and send': 'உறுதிப்படுத்தி அனுப்பு',
  Preview: 'முன்னோட்டம்',
  'Only when the bus is stopped; not a guarantee of safe driving. Provisional GPS standstill check.':
    'பேருந்து நிறுத்தப்பட்டிருக்கும்போது மட்டுமே; பாதுகாப்பான ஓட்டுதலுக்கு உத்தரவாதம் இல்லை. தற்காலிக GPS நிலைச் சரிபார்ப்பு.',
  'Checking that the bus is stopped…': 'பேருந்து நிறுத்தப்பட்டுள்ளதா எனச் சரிபார்க்கப்படுகிறது…',
  'Waiting 10 seconds for a second GPS reading…': 'இரண்டாவது GPS அளவீட்டிற்காக 10 விநாடிகள் காத்திருக்கிறது…',
  'Stop the bus in a safe place and try again. If the phone has no GPS, call the office.':
    'பாதுகாப்பான இடத்தில் பேருந்தை நிறுத்திவிட்டு மீண்டும் முயலவும். தொலைபேசியில் GPS இல்லையென்றால் அலுவலகத்தை அழைக்கவும்.',
  'Message type': 'செய்தி வகை',
  Minutes: 'நிமிடங்கள்',
  'Message (required, 10 to 300 characters)': 'செய்தி (கட்டாயம், 10 முதல் 300 எழுத்துகள்)',
  'Optional message (plain text, no links)': 'விருப்பச் செய்தி (சாதாரண உரை, இணைப்புகள் கூடாது)',
  'Recipients: {count}': 'பெறுநர்கள்: {count}',
  'Second contact': 'இரண்டாவது தொடர்பு',
  'Your second contact is saved.': 'உங்கள் இரண்டாவது தொடர்பு சேமிக்கப்பட்டது.',
  'Phone notifications on this device': 'இந்தச் சாதனத்தில் தொலைபேசி அறிவிப்புகள்',
  'In-app notifications: always on': 'செயலியில் அறிவிப்புகள்: எப்போதும் இயங்கும்',
  'Every bus, trip and attendance update appears under the bell.':
    'ஒவ்வொரு பேருந்து, பயணம் மற்றும் வருகைப் புதுப்பிப்பும் மணிக்குறியின் கீழ் தோன்றும்.',
  'Send a notice to parents and students with an account. Preview and confirm before sending.':
    'கணக்கு உள்ள பெற்றோர்கள் மற்றும் மாணவர்களுக்கு அறிவிப்பு அனுப்பவும். அனுப்பும் முன் முன்னோட்டம் பார்த்து உறுதிப்படுத்தவும்.',
  'Compose notice': 'அறிவிப்பு உருவாக்கு',
  Recipients: 'பெறுநர்கள்',
  'Choose a route': 'ஒரு வழித்தடத்தைத் தேர்ந்தெடுக்கவும்',
  'Choose a trip': 'ஒரு பயணத்தைத் தேர்ந்தெடுக்கவும்',
  'Search students': 'மாணவர்களைத் தேடு',
  'Selected: {count}': 'தேர்ந்தெடுக்கப்பட்டவை: {count}',
  Selected: 'தேர்ந்தெடுக்கப்பட்டது',
  'This sends a notice to every active student and parent in your schools.':
    'இது உங்கள் பள்ளிகளில் உள்ள செயலில் உள்ள அனைத்து மாணவர்களுக்கும் பெற்றோர்களுக்கும் அறிவிப்பு அனுப்பும்.',
  'Type "{phrase}" to confirm': 'உறுதிப்படுத்த "{phrase}" எனத் தட்டச்சு செய்யவும்',
  'To cancel a trip, open it from the': 'ஒரு பயணத்தை ரத்து செய்ய, அதைத் திறக்கவும்:',
  'page so its status and family notice stay aligned.': 'பக்கம் — அதன் நிலையும் குடும்ப அறிவிப்பும் பொருந்தியிருக்கும்.',
  'Sent notice history': 'அனுப்பிய அறிவிப்புகள் வரலாறு',
  'No notices sent yet.': 'இன்னும் அறிவிப்புகள் எதுவும் அனுப்பப்படவில்லை.',
  'Delivered: {count}': 'வழங்கப்பட்டது: {count}',
  'Phone sent: {count}': 'தொலைபேசிக்கு அனுப்பப்பட்டது: {count}',
  'Phone failed: {count}': 'தொலைபேசி தோல்வி: {count}',
  'Withdrawn: {count}': 'திரும்பப் பெறப்பட்டது: {count}',
  'Not connected: {count}': 'இணைப்பில் இல்லை: {count}',
  'Unknown notice kind.': 'தெரியாத அறிவிப்பு வகை.',
  'Manual notifications are turned off.': 'கைமுறை அறிவிப்புகள் நிறுத்தப்பட்டுள்ளன.',
  'Choose 5, 10, 15, 20 or 30 minutes.': '5, 10, 15, 20 அல்லது 30 நிமிடங்களைத் தேர்ந்தெடுக்கவும்.',
  'You can only send notices for your own assigned trip.': 'உங்களுக்கு ஒதுக்கப்பட்ட பயணத்திற்கு மட்டுமே அறிவிப்பு அனுப்ப முடியும்.',
  'Notices can only be sent while the trip is in progress or interrupted.':
    'பயணம் நடைபெறும்போது அல்லது இடைநிறுத்தப்பட்டிருக்கும்போது மட்டுமே அறிவிப்பு அனுப்ப முடியும்.',
  'You cannot send a notice to recipients outside your schools.':
    'உங்கள் பள்ளிகளுக்கு வெளியே உள்ள பெறுநர்களுக்கு அறிவிப்பு அனுப்ப முடியாது.',
  'Choose a trip.': 'ஒரு பயணத்தைத் தேர்ந்தெடுக்கவும்.',
  'Choose a route.': 'ஒரு வழித்தடத்தைத் தேர்ந்தெடுக்கவும்.',
  'Choose a bus.': 'ஒரு பேருந்தைத் தேர்ந்தெடுக்கவும்.',
  'Choose at least one student.': 'குறைந்தது ஒரு மாணவரையாவது தேர்ந்தெடுக்கவும்.',
  'Unknown recipient scope.': 'தெரியாத பெறுநர் வரம்பு.',
  'must have at least 8 characters': 'குறைந்தது 8 எழுத்துகள் இருக்க வேண்டும்',
  'must be 5, 10, 15, 20 or 30': '5, 10, 15, 20 அல்லது 30 ஆக இருக்க வேண்டும்',
  'links are not allowed in messages': 'செய்திகளில் இணைப்புகள் அனுமதிக்கப்படவில்லை',
  'is not supported': 'ஆதரிக்கப்படவில்லை',
  'You have reached the limit of 10 notices for this trip.': 'இந்தப் பயணத்திற்கான 10 அறிவிப்பு வரம்பை எட்டிவிட்டீர்கள்.',
  'Drivers may send at most 3 notices per trip in 10 minutes.':
    'ஓட்டுநர்கள் ஒரு பயணத்திற்கு 10 நிமிடங்களில் அதிகபட்சம் 3 அறிவிப்புகளே அனுப்ப முடியும்.',
  'Office users may send at most 20 notices an hour.': 'அலுவலகப் பயனர்கள் ஒரு மணி நேரத்தில் அதிகபட்சம் 20 அறிவிப்புகளே அனுப்ப முடியும்.',
  'Each school may send at most 10 announcements to everyone per day.':
    'ஒவ்வொரு பள்ளியும் ஒரு நாளில் அனைவருக்கும் அதிகபட்சம் 10 அறிவிப்புகளே அனுப்ப முடியும்.',

  // Pickup waiting (add-manual-notifications Phase B)
  'Early departure request sent to the office.': 'முன்கூட்டியே புறப்படும் கோரிக்கை அலுவலகத்திற்கு அனுப்பப்பட்டது.',
  'Pickup {time}': 'அழைப்பு {time}',
  'Arrived {time}': 'வந்த நேரம் {time}',
  'Wait until {time}': '{time} வரை காத்திருக்கவும்',
  '{count} min left': '{count} நிமிடம் உள்ளது',
  '{count} s left': '{count} விநாடி உள்ளது',
  'Early departure request waiting for the office.': 'முன்கூட்டியே புறப்படும் கோரிக்கை அலுவலகப் பதிலுக்காகக் காத்திருக்கிறது.',
  'Early departure approved: {reason}': 'முன்கூட்டியே புறப்பட அனுமதி: {reason}',
  'Early departure refused: {reason}': 'முன்கூட்டியே புறப்பட மறுப்பு: {reason}',
  'Request early departure': 'முன்கூட்டியே புறப்பட அனுமதி கோரு',
  'Early departure requested': 'முன்கூட்டியே புறப்பட அனுமதி கோரப்பட்டது',
  'Details (required for other)': 'விவரங்கள் (மற்றவற்றிற்குக் கட்டாயம்)',
  'Early departure exceptions': 'முன்கூட்டியே புறப்படும் விலக்குகள்',
  'Authorise rest of trip in advance': 'மீதமுள்ள பயணத்திற்கு முன்கூட்டியே அனுமதி அளி',
  'No early departure exceptions recorded.': 'முன்கூட்டியே புறப்படும் விலக்குகள் எதுவும் பதிவு செய்யப்படவில்லை.',
  'Rest of trip': 'மீதமுள்ள பயணம்',
  'Stop {index}': 'நிறுத்தம் {index}',
  Refuse: 'மறு',
  'Wait until the scheduled pickup time before leaving this stop.':
    'இந்த நிறுத்தத்திலிருந்து புறப்படுவதற்கு முன் திட்டமிட்ட அழைப்பு நேரம் வரை காத்திருக்கவும்.',
  'Only the driver of this trip can request an early departure exception.':
    'இந்தப் பயணத்தின் ஓட்டுநர் மட்டுமே முன்கூட்டியே புறப்படும் விலக்கு கோர முடியும்.',
  'Choose a pickup stop.': 'ஒரு அழைப்பு நிறுத்தத்தைத் தேர்ந்தெடுக்கவும்.',
  'This exception request was not found.': 'இந்த விலக்கு கோரிக்கை கிடைக்கவில்லை.',

  // Overdue running trip safety alert (add-overdue-trip-safety-alert)
  'Overdue trip alert after (minutes)': 'தாமதமான பயண எச்சரிக்கை (நிமிடங்கள்)',
  'Running trips past planned end plus this grace period raise an alert; never auto-completes.':
    'திட்டமிட்ட முடிவையும் இந்த அவகாச நேரத்தையும் கடந்த பயணங்களுக்கு எச்சரிக்கை அனுப்பப்படும்; பயணம் தானாக முடிக்கப்படாது.',
};
