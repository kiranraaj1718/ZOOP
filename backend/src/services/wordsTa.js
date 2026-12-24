/**
 * Tamil notification texts for families (add-tamil-and-driver-mode 2.3). DRAFT: written without a native-speaker
 * review; every text is listed for review in docs/26-tamil-review.md. Office notifications stay English for now.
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
