/**
 * Tamil notification texts for families (add-tamil-and-driver-mode 2.3). DRAFT: written without a native-speaker
 * review; every text is listed for review in docs/26-tamil-review.md. Office notifications stay English for now,
 * except the alert of a driver's early-departure request (departureRequestTa).
 *
 * Each function answers { title, text } like its English counterpart, or null when there is no Tamil text, in which
 * case the English one is used.
 */
const minutes = (seconds) => Math.max(1, Math.round(Math.abs(seconds) / 60));
const tripName = (trip) => `${trip.routeName} (${trip.direction === 'morning' ? 'காலை' : 'மாலை'})`;
const placeOf = (point) => (point?.kind === 'school' ? 'பள்ளி' : point?.name);

/** Trip events, in the order of wordsFor in notificationService.js. */
export function tripWordsTa(event, trip, point, clock) {
  const at = placeOf(point);
  const time = (moment) => clock(moment, trip.timeZone);
  switch (event.kind) {
    case 'trip_started':
      return { title: 'பேருந்து புறப்பட்டது', text: `${tripName(trip)} ${time(event.at)} மணிக்குப் புறப்பட்டது.` };
    case 'trip_completed':
      return { title: 'பயணம் நிறைவடைந்தது', text: `${tripName(trip)} ${time(event.at)} மணிக்கு நிறைவடைந்தது.` };
    case 'trip_cancelled':
      return {
        title: 'பயணம் ரத்து செய்யப்பட்டது',
        text: `${tripName(trip)} ரத்து செய்யப்பட்டது.${event.reason ? ` ${event.reason}` : ''}`,
      };
    case 'approaching':
      return { title: 'பேருந்து அருகில் உள்ளது', text: `${at} வர சுமார் ${minutes(event.seconds)} நிமிடம் ஆகும்.` };
    case 'arrived':
      return {
        title: point?.kind === 'school' ? 'பேருந்து பள்ளியை அடைந்தது' : 'பேருந்து வந்துவிட்டது',
        text: `${tripName(trip)} ${time(event.at)} மணிக்கு ${at} வந்தடைந்தது.`,
      };
    case 'delayed':
      return {
        title: 'பேருந்து தாமதமாக வருகிறது',
        text: `${at}: சுமார் ${minutes(event.seconds)} நிமிடம் தாமதம்; ${time(event.estimated)} மணிக்கு எதிர்பார்க்கப்படுகிறது.`,
      };
    case 'delay_recovered':
      return {
        title: 'பேருந்து மீண்டும் நேரத்துக்கு வருகிறது',
        text: `${tripName(trip)} இப்போது ${time(event.estimated)} மணிக்கு ${at} வரும் என எதிர்பார்க்கப்படுகிறது.`,
      };
    case 'stop_missed':
      return {
        title: 'பேருந்து நிறுத்தத்தில் நிற்கவில்லை',
        text: `${tripName(trip)} ${time(event.at)} மணிக்கு ${at} நிறுத்தத்தில் நிற்காமல் சென்றது. பள்ளி அலுவலகத்துக்குத் தெரிவிக்கப்பட்டுள்ளது.`,
      };
    case 'early_arrival':
      return {
        title: 'பேருந்து முன்கூட்டியே வந்தது',
        text: `${tripName(trip)} திட்டமிட்ட நேரத்துக்கு ${minutes(event.seconds)} நிமிடம் முன்பே, ${time(event.at)} மணிக்கு ${at} வந்தடைந்தது.`,
      };
    case 'running_early':
      return {
        title: 'பேருந்து முன்கூட்டியே வருகிறது',
        text:
          trip.direction === 'morning'
            ? `சுமார் ${minutes(event.seconds)} நிமிடம் முன்கூட்டியே வருகிறது. அழைத்துச் செல்லும் நேரம் ${time(point?.plannedArrival ?? event.estimated)} ஆகவே இருக்கும்; அதுவரை பேருந்து காத்திருக்கும்.`
            : `${at} நிறுத்தத்திற்குப் பேருந்து சுமார் ${minutes(event.seconds)} நிமிடம் முன்கூட்டியே, ${time(event.estimated)} மணிக்கு வரும் என எதிர்பார்க்கப்படுகிறது. உங்கள் குழந்தையை அழைத்துச் செல்ல அங்கு இருக்கவும்.`,
      };
    case 'early_recovered':
      return {
        title: 'பேருந்து மீண்டும் நேரத்துக்கு வருகிறது',
        text: `${tripName(trip)} இப்போது ${time(event.estimated)} மணிக்கு ${at} வரும் என எதிர்பார்க்கப்படுகிறது.`,
      };
    case 'notice_early_departure':
      return {
        title: 'பேருந்து முன்கூட்டியே புறப்பட்டது',
        text: `பேருந்து ${time(event.at)} மணிக்கு, அழைத்துச் செல்லும் நேரத்திற்கு முன்பே ${at} நிறுத்தத்திலிருந்து புறப்பட்டது. போக்குவரத்து அலுவலகத்தைத் தொடர்பு கொள்ளவும்.${event.reason ? ` ${event.reason}` : ''}`,
      };
    default:
      return null;
  }
}

/** Boarding, drop-off and absence, as in WORDS of attendanceService.js. */
export const ATTENDANCE_WORDS_TA = {
  boarded: (name, at) => ({ title: `${name} பேருந்தில் ஏறினார்`, text: `${name} ${at} மணிக்குப் பேருந்தில் ஏறினார்.` }),
  dropped_off: (name, at) => ({
    title: `${name} பேருந்திலிருந்து இறங்கினார்`,
    text: `${name} ${at} மணிக்குப் பேருந்திலிருந்து இறங்கினார்.`,
  }),
  absent: (name) => ({
    title: `${name} வரவில்லை எனப் பதிவு`,
    text: `${name} பேருந்துக்கு வரவில்லை என ஓட்டுநர் பதிவு செய்துள்ளார்.`,
  }),
};

/** The school's message to families about an urgent incident. */
export const incidentFamilyTa = (phone) => ({
  title: 'பள்ளியிலிருந்து செய்தி',
  text: `உங்கள் குழந்தையின் பேருந்தில் நடந்த ஒரு சம்பவத்தைப் பள்ளி கவனித்து வருகிறது.${phone ? ` போக்குவரத்து அலுவலகம்: ${phone}.` : ''}`,
});

/** A reply of the school to a parent's concern. The reply itself stays as the office wrote it. */
export const concernReplyTa = (subject, text) => ({ title: `"${subject}" குறித்து பதில்`, text });

/** Manual notice texts for drivers and the office (add-manual-notifications). */
export function noticeWordsTa({ kind, minutes: mins, direction = null, source = 'office' }) {
  switch (kind) {
    case 'notice_delayed':
      return { title: 'பேருந்து தாமதமாக வருகிறது', text: `சுமார் ${mins} நிமிடம் தாமதமாக வருகிறது.` };
    case 'notice_early':
      return {
        title: 'பேருந்து முன்கூட்டியே வருகிறது',
        text:
          direction === 'evening'
            ? `சுமார் ${mins} நிமிடம் முன்கூட்டியே வருகிறது. உங்கள் குழந்தையை அழைத்துச் செல்லத் தயாராக இருக்கவும்.`
            : `சுமார் ${mins} நிமிடம் முன்கூட்டியே வருகிறது. அழைத்துச் செல்லும் நேரம் மாறாது; அதுவரை பேருந்து காத்திருக்கும்.`,
      };
    case 'notice_on_time':
      return {
        title: 'பேருந்து மீண்டும் நேரத்துக்கு வருகிறது',
        text: 'பேருந்து திட்டமிட்ட நேரத்திற்கு அருகில் வரும் என எதிர்பார்க்கப்படுகிறது.',
      };
    case 'notice_traffic':
      return { title: 'கடும் போக்குவரத்து நெரிசல்', text: 'கடும் போக்குவரத்து நெரிசலால் பேருந்து தாமதமாகிறது.' };
    case 'notice_breakdown':
      return {
        title: 'பேருந்து பழுது',
        text: 'பழுது காரணமாகப் பேருந்து நிறுத்தப்பட்டுள்ளது. போக்குவரத்து அலுவலகத்திற்குத் தெரிவிக்கப்பட்டுள்ளது.',
      };
    case 'announcement':
      return { title: source === 'driver' ? 'ஓட்டுநரின் செய்தி' : 'பள்ளியின் அறிவிப்பு', text: '' };
    default:
      return null;
  }
}

export const noticePrefixTa = (source) => (source === 'driver' ? 'ஓட்டுநரின் செய்தி' : 'பள்ளியின் செய்தி');

/** Draft Tamil texts for overdue running trips (add-overdue-trip-safety-alert). Office-facing; native review pending. */
export function overdueTripTa(kind, { where, at, minutes: mins, missingAttendance = false, call = '' } = {}) {
  if (kind === 'overdue_unverified') {
    const why = missingAttendance
      ? 'வருகைப் பதிவு இல்லை அல்லது ஒத்திசைக்கப்படவில்லை.'
      : 'வருகைப் பதிவு முழுமையாக இல்லை அல்லது நிச்சயமற்றதாக உள்ளது.';
    return {
      title: 'தாமதமான பயணத்தின் வருகைப் பதிவு சரிபார்க்கப்படவில்லை',
      text: `${where} திட்டமிட்ட முடிவைக் கடந்தும் (${at}) திறந்திருக்கிறது: ${why} ஓட்டுநர்/உதவியாளரை அழைத்து, பயணத்தை முடிக்கும் முன் ஒவ்வொரு இருக்கையையும் நேரில் சரிபார்க்கவும்.${call}`.slice(
        0,
        400,
      ),
    };
  }
  return {
    title: 'பயணம் இன்னும் முடிக்கப்படவில்லை',
    text: `${where} திட்டமிட்ட முடிவைக் (${at}) கடந்து ${mins} நிமிடமாக திறந்திருக்கிறது. பதிவு செய்யப்பட்ட குழந்தைகள் இறங்கியதாகத் தெரிகிறது. ஓட்டுநர்/உதவியாளரை அழைத்து, ஒவ்வொரு இருக்கையையும் நேரில் சரிபார்த்து பயணத்தை முடிக்கவும்.`.slice(
      0,
      400,
    ),
  };
}

/** Tamil words of a driver's reason for leaving a pickup stop early (task 6.6); "other" uses the driver's own text. */
export const DEPARTURE_REASON_TA = { road_closure: 'சாலை மூடல் அல்லது ஆபத்து', office_instruction: 'அலுவலக அறிவுறுத்தல்' };

/**
 * The office alert of a driver's early-departure request (task 6.6): the only office notification with Tamil, for
 * office users who chose Tamil. `pickup` is the stop's pickup time, `why` the reason in Tamil.
 */
export const departureRequestTa = ({ routeName, stopName, pickup, why }) => ({
  title: 'முன்கூட்டியே புறப்பட அனுமதி கோரிக்கை',
  text: `${routeName}: ${stopName} நிறுத்தத்திலிருந்து அழைத்துச் செல்லும் நேரம் ${pickup}-க்கு முன்பே புறப்பட ஓட்டுநர் அனுமதி கேட்கிறார். காரணம்: ${why}. பயணப் பக்கத்தில் நீங்கள் அனுமதிக்கும் அல்லது மறுக்கும் வரை பேருந்து காத்திருக்கும்.`,
});
