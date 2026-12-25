/**
 * Tamil of the server's messages with values, and of the server words put into them. Plain data, so that
 * scripts/tests/tamil-coverage.test.mjs can compare it with the backend; i18n/serverMessages.js uses it.
 */
export const SERVER_TEMPLATES = [
  { code: 'ALREADY_EXISTS', en: 'This {1} is already in use.', ta: 'இந்த {1} ஏற்கெனவே பயன்பாட்டில் உள்ளது.' },
  { code: 'UNKNOWN_CITY', en: 'Unknown city "{1}".', ta: 'தெரியாத நகரம் "{1}".' },
  {
    code: 'OUT_OF_RANGE',
    en: 'A notice can be given for today and the next {1} days.',
    ta: 'இன்றைக்கும் அடுத்த {1} நாட்களுக்கும் அறிவிப்பு கொடுக்கலாம்.',
  },
  {
    code: 'TRIP_STARTED',
    en: 'The {1} trip has already started. Please call the transport office{2}.',
    ta: '{1} பயணம் ஏற்கெனவே தொடங்கிவிட்டது. போக்குவரத்து அலுவலகத்தை அழைக்கவும்{2}.',
  },
  { code: 'GRANT_NOT_ALLOWED', en: 'The role {1} cannot receive: {2}.', ta: '{1} பங்குக்கு இவற்றை வழங்க முடியாது: {2}.' },
  {
    code: 'REASON_REQUIRED',
    en: 'Say why {1} gets {2} (at least 10 characters).',
    ta: '{1} ஏன் {2} பெறுகிறது என்று கூறவும் (குறைந்தது 10 எழுத்துகள்).',
  },
  {
    code: 'TOO_MANY_ATTEMPTS',
    en: 'Too many attempts. Please try again in {1} minutes.',
    ta: 'அதிகமான முயற்சிகள். {1} நிமிடங்களில் மீண்டும் முயலவும்.',
  },
  {
    code: 'WRONG_BUS',
    en: '{1} is not on this bus{2}. Keep the child with you and wait for the office: they have been told.',
    ta: '{1} இந்தப் பேருந்தில் இல்லை{2}. குழந்தையை உங்களுடன் வைத்திருந்து அலுவலகத்துக்காகக் காத்திருக்கவும்: அவர்களுக்குத் தெரிவிக்கப்பட்டது.',
  },
  { code: 'ATTENDANT_TAKEN', en: 'This attendant goes with {1} already.', ta: 'இந்த உதவியாளர் ஏற்கெனவே {1} உடன் செல்கிறார்.' },
  {
    code: 'TOO_MANY_OPEN',
    en: 'You have {1} open concerns. Please wait for an answer to one of them.',
    ta: 'உங்களிடம் {1} திறந்த கவலைகள் உள்ளன. அவற்றில் ஒன்றுக்குப் பதில் வரும் வரை காத்திருக்கவும்.',
  },
  {
    code: 'DAY_OUT_OF_RANGE',
    en: 'A day from today to {1} days ahead can be cancelled.',
    ta: 'இன்று முதல் {1} நாட்கள் வரையிலான ஒரு நாளை ரத்து செய்யலாம்.',
  },
  {
    code: 'SEATS_IN_USE',
    en: '{1} seats are in use on the fullest trip of this bus. Move those students first.',
    ta: 'இந்தப் பேருந்தின் மிக நிறைந்த பயணத்தில் {1} இருக்கைகள் பயன்பாட்டில் உள்ளன. முதலில் அந்த மாணவர்களை மாற்றவும்.',
  },
  {
    code: 'BUS_ON_ROUTE',
    en: 'This bus is on {1}. Give those routes another bus first.',
    ta: 'இந்தப் பேருந்து {1} இல் உள்ளது. முதலில் அந்த வழித்தடங்களுக்கு வேறொரு பேருந்தைக் கொடுக்கவும்.',
  },
  // The value is a whole sentence of the server (driverProblems), translated as a value.
  { code: 'DRIVER_NOT_AVAILABLE', en: '{1}.', ta: '{1}.' },
  { code: 'DRIVER_ASSIGNED', en: '{1} already drives {2}.', ta: '{1} ஏற்கெனவே {2} ஐ ஓட்டுகிறார்.' },
  {
    code: 'ODOMETER_LOWER',
    en: 'The odometer cannot go back: the last reading is {1} km on {2}.',
    ta: 'ஓடோமீட்டர் பின்னோக்கிச் செல்ல முடியாது: கடைசி அளவீடு {2} அன்று {1} கி.மீ.',
  },
  {
    code: 'TOO_FAR_SINCE_FILL',
    en: 'More than {1} km since the last fill-up ({2} km on {3}). Check the odometer, or record the missing fill-up first.',
    ta: 'கடைசி எரிபொருள் நிரப்புதலுக்குப் பிறகு {1} கி.மீ.க்கு மேல் ({3} அன்று {2} கி.மீ). ஓடோமீட்டரைச் சரிபார்க்கவும், அல்லது விடுபட்ட நிரப்புதலை முதலில் பதிவு செய்யவும்.',
  },
  {
    code: ['OUTSIDE_AREA', 'OUTSIDE_CITY'],
    en: 'This position is outside the service area of {1}.',
    ta: 'இந்த இடம் {1} இன் சேவைப் பகுதிக்கு வெளியே உள்ளது.',
  },
  { code: 'MALFORMED', en: 'The quotation marks near line {1} do not match.', ta: 'வரி {1} அருகே மேற்கோள் குறிகள் பொருந்தவில்லை.' },
  { code: 'UNEXPECTED_COLUMNS', en: 'These columns are not known: {1}.', ta: 'இந்த நெடுவரிசைகள் தெரியாதவை: {1}.' },
  { code: 'MISSING_COLUMNS', en: 'These columns are missing: {1}.', ta: 'இந்த நெடுவரிசைகள் இல்லை: {1}.' },
  {
    code: 'TOO_MANY_ROWS',
    en: 'The file has more than {1} students. Please split it.',
    ta: 'கோப்பில் {1} மாணவர்களுக்கு மேல் உள்ளனர். அதைப் பிரிக்கவும்.',
  },
  {
    code: 'INVALID_MATRIX',
    en: 'The road matrix cannot be used: it is not {1} by {2}.',
    ta: 'சாலை அட்டவணையைப் பயன்படுத்த முடியாது: அது {1} x {2} அளவில் இல்லை.',
  },
  { code: 'WRONG_CLASS', en: '{1} has no class {2}.', ta: '{1} இல் {2} வகுப்பு இல்லை.' },
  { code: 'WRONG_CLASS', en: '{1} has no section {2}.', ta: '{1} இல் {2} பிரிவு இல்லை.' },
  {
    code: 'VEHICLE_UNAVAILABLE',
    en: '{1} of the chosen buses can no longer be used. Choose the buses again.',
    ta: 'தேர்ந்தெடுத்த பேருந்துகளில் {1} இனி பயன்படுத்த முடியாது. பேருந்துகளை மீண்டும் தேர்ந்தெடுக்கவும்.',
  },
  {
    code: 'OSRM_CITY_MISMATCH',
    en: 'AI route optimisation is not available for {1} yet because road routing (OSRM) is running for {2}.',
    ta: 'சாலை வழிகாட்டல் (OSRM) {2} க்கு இயங்குவதால், {1} க்கு AI வழித்தட மேம்படுத்தல் இன்னும் கிடைக்கவில்லை.',
  },
  {
    code: 'LIMIT_ABOVE_SETTINGS',
    en: 'The longest route can be at most {1} minutes, the limit of the settings that publishing applies.',
    ta: 'மிக நீளமான வழித்தடம் அதிகபட்சம் {1} நிமிடங்கள் இருக்கலாம்; வெளியிடும்போது பயன்படுத்தப்படும் அமைப்புகளின் வரம்பு இது.',
  },
  { code: 'DATE_TOO_LATE', en: 'Choose a first day within {1} days.', ta: '{1} நாட்களுக்குள் ஒரு முதல் நாளைத் தேர்ந்தெடுக்கவும்.' },
  { code: 'NOT_APPROVABLE', en: 'This proposal could not be published: {1}.', ta: 'இந்தப் பரிந்துரையை வெளியிட முடியவில்லை: {1}.' },
  {
    code: 'SEATS_WOULD_BE_LOST',
    en: '{1} students who have a seat now would lose it. This proposal cannot be approved.',
    ta: 'இப்போது இருக்கை உள்ள {1} மாணவர்கள் அதை இழப்பார்கள். இந்தப் பரிந்துரையை அங்கீகரிக்க முடியாது.',
  },
  {
    code: 'OSRM_CITY_MISMATCH',
    en: 'Road routing is not running for {1} yet (configured for {2}).',
    ta: '{1} க்குச் சாலை வழிகாட்டல் இன்னும் இயங்கவில்லை ({2} க்கு அமைக்கப்பட்டுள்ளது).',
  },
  { code: 'NOT_FOUND', en: 'This {1} was not found.', ta: 'இந்த {1} கிடைக்கவில்லை.' },
  {
    code: 'BUS_ON_TRIP',
    en: 'This bus is on the road with {1}. Interrupt or end that trip first.',
    ta: 'இந்தப் பேருந்து {1} உடன் சாலையில் உள்ளது. முதலில் அந்தப் பயணத்தை இடைநிறுத்தவும் அல்லது முடிக்கவும்.',
  },
  { code: 'WRONG_AREA', en: 'A role for the {1} area cannot have: {2}.', ta: '{1} பகுதிக்கான பங்குக்கு இவை இருக்க முடியாது: {2}.' },
  {
    code: 'WRONG_STOP',
    en: 'A location does not belong to this school or is not used in the {1}.',
    ta: 'ஒரு இடம் இந்தப் பள்ளிக்குச் சொந்தமானதல்ல அல்லது {1} இல் பயன்படுத்தப்படவில்லை.',
  },
  {
    code: 'ROUTE_IN_USE',
    en: '{1} students have seats on {2} from that day and are not part of the change. Move or cancel them first.',
    ta: 'அந்த நாள் முதல் {2} இல் {1} மாணவர்களுக்கு இருக்கைகள் உள்ளன, அவர்கள் இந்த மாற்றத்தில் இல்லை. முதலில் அவர்களை மாற்றவும் அல்லது ரத்து செய்யவும்.',
  },
  { code: 'WRONG_ORDER', en: 'A route that is {1} cannot become {2}.', ta: '{1} நிலையில் உள்ள வழித்தடம் {2} ஆக மாற முடியாது.' },
  {
    code: 'ROUTE_IN_USE',
    en: '{1} students have seats on this route. Move or cancel them first.',
    ta: 'இந்த வழித்தடத்தில் {1} மாணவர்களுக்கு இருக்கைகள் உள்ளன. முதலில் அவர்களை மாற்றவும் அல்லது ரத்து செய்யவும்.',
  },
  { code: 'CLASS_IN_USE', en: 'Students are still in: {1}.', ta: 'மாணவர்கள் இன்னும் இவற்றில் உள்ளனர்: {1}.' },
  { code: 'ROUTE_NOT_PUBLISHED', en: '{1} is not published.', ta: '{1} வெளியிடப்படவில்லை.' },
  { code: 'ROUTE_NOT_IN_FORCE', en: '{1} is not in force on {2}.', ta: '{2} அன்று {1} நடைமுறையில் இல்லை.' },
  {
    code: 'ROUTE_ENDS',
    en: '{1} ends on {2}. Choose a last day for the seat that is not later.',
    ta: '{1} {2} அன்று முடிகிறது. அதற்குப் பிந்தாத ஒரு கடைசி நாளை இருக்கைக்குத் தேர்ந்தெடுக்கவும்.',
  },
  { code: 'STOP_NOT_ON_ROUTE', en: '{1} does not serve this location.', ta: '{1} இந்த இடத்துக்குச் சேவை செய்வதில்லை.' },
  { code: 'BUS_UNAVAILABLE', en: '{1} cannot be used: {2}.', ta: '{1} ஐப் பயன்படுத்த முடியாது: {2}.' },
  { code: 'STUDENT_INACTIVE', en: '{1} is not active.', ta: '{1} செயலில் இல்லை.' },
  { code: 'TRANSPORT_DISABLED', en: '{1} does not use transport in the {2}.', ta: '{1} {2} இல் போக்குவரத்தைப் பயன்படுத்துவதில்லை.' },
  { code: 'STOP_MISSING', en: '{1} has no location for the {2} yet.', ta: '{1} க்கு {2} க்கான இடம் இன்னும் இல்லை.' },
  { code: 'WRONG_DIRECTION', en: '{1} does not run in the {2}.', ta: '{1} {2} இல் இயங்குவதில்லை.' },
  { code: 'OTHER_SCHOOL', en: '{1} and {2} belong to different schools.', ta: '{1}, {2} வெவ்வேறு பள்ளிகளைச் சேர்ந்தவை.' },
  {
    code: ['ALREADY_ALLOCATED', 'SEAT_ALLOCATED'],
    en: '{1} already has a seat in the {2}.',
    ta: '{1} க்கு {2} இல் ஏற்கெனவே இருக்கை உள்ளது.',
  },
  { code: 'NO_CHANGE', en: '{1} already has exactly this seat.', ta: '{1} க்கு ஏற்கெனவே இதே இருக்கை உள்ளது.' },
  { code: 'NO_SEATS', en: '{1} has no free seat in this period.', ta: 'இந்தக் காலத்தில் {1} இல் காலி இருக்கை இல்லை.' },
  {
    code: 'WAITING_FIRST',
    en: 'The free seats of {1} are needed for {2} waiting students.',
    ta: '{1} இன் காலி இருக்கைகள் காத்திருக்கும் {2} மாணவர்களுக்குத் தேவை.',
  },
  {
    code: 'POSSIBLE_DUPLICATE',
    en: '{1} ({2}) is only {3} m away in a straight line. Is this really a different stop?',
    ta: '{1} ({2}) நேர்கோட்டில் {3} மீ தொலைவில் மட்டுமே உள்ளது. இது உண்மையில் வேறொரு நிறுத்தமா?',
  },
  { code: 'STOP_ON_ROUTE', en: '{1} is on {2}. Change the route first.', ta: '{1} {2} இல் உள்ளது. முதலில் வழித்தடத்தை மாற்றவும்.' },
  {
    code: 'STOP_IN_USE',
    en: '{1} students use {2} in the {3}. Give them another stop first.',
    ta: '{3} இல் {1} மாணவர்கள் {2} ஐப் பயன்படுத்துகின்றனர். முதலில் அவர்களுக்கு வேறொரு நிறுத்தத்தைக் கொடுக்கவும்.',
  },
  {
    code: 'OSRM_CITY_MISMATCH',
    en: 'Road distance is not available for {1} yet because routing is configured for {2}.',
    ta: 'வழிகாட்டல் {2} க்கு அமைக்கப்பட்டுள்ளதால், {1} க்குச் சாலைத் தூரம் இன்னும் கிடைக்கவில்லை.',
  },
  {
    code: 'WRONG_STOP',
    en: 'The {1} stop does not exist, is inactive or is not used in the {2}.',
    ta: '{1} நிறுத்தம் இல்லை, செயலில் இல்லை, அல்லது {2} இல் பயன்படுத்தப்படவில்லை.',
  },
  {
    code: 'SEAT_ALLOCATED',
    en: '{1} has a seat in the {2}. Change or cancel the seat first.',
    ta: '{1} க்கு {2} இல் இருக்கை உள்ளது. முதலில் இருக்கையை மாற்றவும் அல்லது ரத்து செய்யவும்.',
  },
  {
    code: 'STOP_MISSING',
    en: 'This student needs transport and a location for the {1} first.',
    ta: 'முதலில் இந்த மாணவருக்கு {1} க்கான போக்குவரத்தும் இடமும் தேவை.',
  },
  { code: 'WRONG_STATUS', en: 'A trip that is {1} cannot {2}.', ta: '{1} நிலையில் உள்ள பயணத்தை {2} முடியாது.' },
  {
    code: 'TOO_EARLY',
    en: 'This trip can be started from {1} minutes before its planned start.',
    ta: 'திட்டமிட்ட தொடக்கத்துக்கு {1} நிமிடங்கள் முன்பிருந்து இந்தப் பயணத்தைத் தொடங்கலாம்.',
  },
  { code: 'CANNOT_RUN', en: 'This trip cannot run: {1}.', ta: 'இந்தப் பயணம் இயங்க முடியாது: {1}.' },
  {
    code: 'UNACCOUNTED',
    en: '{1} no drop-off: {2}. Mark each one as got off, or as still on the bus.',
    ta: '{1} இறக்கப் பதிவு இல்லை: {2}. ஒவ்வொருவரையும் இறங்கினார் அல்லது இன்னும் பேருந்தில் உள்ளார் எனக் குறிக்கவும்.',
  },
  {
    code: 'OPEN_INCIDENTS',
    en: '{1} still open on this trip. They stay open after the closure; confirm that you have reviewed them.',
    ta: 'இந்தப் பயணத்தில் {1} இன்னும் திறந்துள்ளன. மூடிய பிறகும் அவை திறந்தே இருக்கும்; அவற்றைப் பார்த்துவிட்டீர்கள் என உறுதிப்படுத்தவும்.',
  },
  { code: 'WRONG_ORDER', en: '{1} is already {2}.', ta: '{1} ஏற்கெனவே {2}.' },
  {
    code: 'NO_SEATS',
    en: '{1} has {2} seats, but {3} students travel.',
    ta: '{1} இல் {2} இருக்கைகள் உள்ளன, ஆனால் {3} மாணவர்கள் பயணிக்கின்றனர்.',
  },
  {
    code: ['BUS_BUSY', 'DRIVER_BUSY'],
    en: '{1} is planned for {2} ({3}) at the same time.',
    ta: '{1} அதே நேரத்தில் {2} ({3}) க்குத் திட்டமிடப்பட்டுள்ளது.',
  },
  { code: 'WRONG_PROFILE', en: 'This role needs {1} details.', ta: 'இந்தப் பங்குக்கு {1} விவரங்கள் தேவை.' },
  {
    code: 'STOP_MISSING',
    en: 'Choose an active location for the {1} first.',
    ta: 'முதலில் {1} க்குச் செயலில் உள்ள இடத்தைத் தேர்ந்தெடுக்கவும்.',
  },
  {
    code: 'ALREADY_WAITING',
    en: '{1} is already on the waiting list for the {2}.',
    ta: '{1} ஏற்கெனவே {2} க்கான காத்திருப்புப் பட்டியலில் உள்ளார்.',
  },
  {
    code: 'DATASET_EXISTS',
    en: 'A dataset with these settings exists already: {1}. The same settings always give the same data.',
    ta: 'இந்த அமைப்புகளுடன் ஒரு தரவுத்தொகுப்பு ஏற்கெனவே உள்ளது: {1}. அதே அமைப்புகள் எப்போதும் அதே தரவைத் தரும்.',
  },
  {
    code: 'SERVICE_UNAVAILABLE',
    en: '{1} is not available at the moment. Please try again shortly.',
    ta: '{1} தற்போது கிடைக்கவில்லை. சிறிது நேரத்தில் மீண்டும் முயலவும்.',
  },
];

/**
 * Words and sentences of the server that are put into a message as values: trip and stop states, what could not be
 * done, directions, bus and driver problems. Only these are translated inside a message; a name never is.
 */
export const SERVER_VALUES = {
  // Trip states (tripService LABEL) and stop states.
  scheduled: 'திட்டமிடப்பட்ட',
  ready: 'தயார்',
  'in progress': 'நடைபெறும்',
  interrupted: 'இடைநிறுத்தப்பட்ட',
  completed: 'முடிந்த',
  cancelled: 'ரத்து செய்யப்பட்ட',
  'closed administratively': 'நிர்வாக ரீதியாக மூடப்பட்ட',
  arrived: 'வந்துவிட்டது',
  departed: 'புறப்பட்டுவிட்டது',
  skipped: 'தவிர்க்கப்பட்டது',
  // What a trip in the wrong state cannot do.
  'be made ready': 'தயார் செய்ய',
  'be started': 'தொடங்க',
  'be interrupted': 'இடைநிறுத்த',
  'be resumed': 'தொடர',
  'be completed': 'முடிக்க',
  'be cancelled': 'ரத்து செய்ய',
  'be closed administratively': 'நிர்வாக ரீதியாக மூட',
  'be closed by exception': 'விதிவிலக்காக மூட',
  'get another bus or driver': 'வேறொரு பேருந்து அல்லது ஓட்டுநரைப் பெற',
  'record stops': 'நிறுத்தங்களைப் பதிவு செய்ய',
  'report a delay': 'தாமதத்தைத் தெரிவிக்க',
  'take an SOS; call the office': 'SOS ஏற்க; அலுவலகத்தை அழைக்கவும்',
  'take new reports': 'புதிய அறிக்கைகளை ஏற்க',
  'take this report': 'இந்த அறிக்கையை ஏற்க',
  // Directions.
  morning: 'காலை',
  evening: 'மாலை',
  'morning and evening': 'காலை மற்றும் மாலை',
  'morning trip': 'காலைப் பயணம்',
  'evening trip': 'மாலைப் பயணம்',
  // Bus and driver problems (eligibility.js), alone or joined.
  'The bus is in maintenance': 'பேருந்து பராமரிப்பில் உள்ளது',
  'The bus is temporarily unavailable': 'பேருந்து தற்காலிகமாகக் கிடைக்கவில்லை',
  'The bus is inactive': 'பேருந்து செயலில் இல்லை',
  'The insurance has expired': 'காப்பீடு காலாவதியாகிவிட்டது',
  'The fitness certificate has expired': 'தகுதிச் சான்றிதழ் காலாவதியாகிவிட்டது',
  'The registration has expired': 'பதிவு காலாவதியாகிவிட்டது',
  'No driver is assigned': 'ஓட்டுநர் ஒதுக்கப்படவில்லை',
  'The driver account is inactive': 'ஓட்டுநர் கணக்கு செயலில் இல்லை',
  'The driver is not available': 'ஓட்டுநர் கிடைக்கவில்லை',
  'The driving licence has expired': 'ஓட்டுநர் உரிமம் காலாவதியாகிவிட்டது',
  'The bus no longer exists': 'பேருந்து இனி இல்லை',
  'The driver no longer exists': 'ஓட்டுநர் இனி இல்லை',
  // Who is busy, and other words put into messages.
  'This bus': 'இந்தப் பேருந்து',
  'This driver': 'இந்த ஓட்டுநர்',
  'The database': 'தரவுத்தளம்',
  'this person': 'இந்த நபர்',
  'this role': 'இந்தப் பங்கு',
};
