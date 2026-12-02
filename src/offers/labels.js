// Tables « valeur de la base → clé de traduction ». Clés littérales : le contrôle i18n les voit toutes.
import { t } from '../i18n.js';

export const CONTRACT = { cdi: 'contract.cdi', alternance: 'contract.alternance', cdd: 'contract.cdd', freelance: 'contract.freelance', internship: 'contract.internship', unknown: 'contract.unknown' };
export const ZONE = { idf: 'zone.idf', big_city: 'zone.big_city', field_france: 'zone.field_france', remote_fr: 'zone.remote_fr', remote_eu: 'zone.remote_eu', other_fr: 'zone.other_fr', outside_france: 'zone.outside_france' };
export const ROLE = { kam: 'role.kam', business_development: 'role.business_development', channel_partnership: 'role.channel_partnership', training_onboarding: 'role.training_onboarding', account_management: 'role.account_management', customer_success: 'role.customer_success', sales_other: 'role.sales_other', other: 'role.other' };
export const SECTOR = { automotive_aftermarket: 'sector.automotive_aftermarket', automotive_oem: 'sector.automotive_oem', mobility_ev: 'sector.mobility_ev', tech_saas: 'sector.tech_saas', robotics_industrial: 'sector.robotics_industrial', industrial_equipment: 'sector.industrial_equipment', telecom_security: 'sector.telecom_security', consumer: 'sector.consumer', other: 'sector.other' };
export const TRAVEL = { none: 'travel.none', low: 'travel.low', medium: 'travel.medium', high: 'travel.high' };
export const WORK_MODE = { onsite: 'workmode.onsite', hybrid: 'workmode.hybrid', remote: 'workmode.remote', field: 'workmode.field' };
export const EXCLUSION = { french_level: 'exclusion.french_level', language_unsupported: 'exclusion.language_unsupported', experience_too_high: 'exclusion.experience_too_high', contract: 'exclusion.contract', location: 'exclusion.location', closed: 'exclusion.closed', deadline_passed: 'exclusion.deadline_passed', skip_list: 'exclusion.skip_list', duplicate: 'exclusion.duplicate', manual: 'exclusion.manual' };
export const SOURCE = { company_site: 'source.company_site', ats_teamtailor: 'source.ats_teamtailor', ats_personio: 'source.ats_personio', ats_lever: 'source.ats_lever', ats_greenhouse: 'source.ats_greenhouse', ats_workday: 'source.ats_workday', ats_other: 'source.ats_other', wttj: 'source.wttj', linkedin: 'source.linkedin', indeed: 'source.indeed', apec: 'source.apec', france_travail: 'source.france_travail', jobleads: 'source.jobleads', arbeitsagentur: 'source.arbeitsagentur', recruiter: 'source.recruiter', referral: 'source.referral', other: 'source.other' };
export const TRIAGE = { new: 'offers.tab.new', kept: 'offers.tab.kept', applied: 'triage.applied', excluded: 'offers.tab.excluded', ignored: 'offers.tab.ignored' };
export const OPEN_STATE = { open: 'openstate.open', closed: 'openstate.closed', unverified: 'openstate.unverified' };
export const SKIP_MATCH = { company: 'skip.match.company', company_title: 'skip.match.company_title', url: 'skip.match.url', keyword: 'skip.match.keyword' };
export const SKIP_REASON = { not_interested: 'skip.reason.not_interested', already_applied: 'skip.reason.already_applied', bad_fit: 'skip.reason.bad_fit', location: 'skip.reason.location', other: 'skip.reason.other' };
export const APP_STATUS = { to_apply: 'status.to_apply', applied: 'status.applied', interview_hr: 'status.interview_hr', interview_manager: 'status.interview_manager', interview_final: 'status.interview_final', offer: 'status.offer', negotiation: 'status.negotiation', accepted: 'status.accepted', rejected: 'status.rejected', withdrawn: 'status.withdrawn', no_response: 'status.no_response' };
export const PERIOD = { year: 'salary.per.year', month: 'salary.per.month', day: 'salary.per.day' };
export const RISK_EXPLAIN = { low: 'risk.explain.low', medium: 'risk.explain.medium', high: 'risk.explain.high', blocking: 'risk.explain.blocking' };
export const SCORE_PARTS = [
  ['language', 'score.part.language'], ['experience', 'score.part.experience'], ['role', 'score.part.role'],
  ['sector', 'score.part.sector'], ['location', 'score.part.location'],
];
export const FLAGS = {
  fr_inferred: 'score.flag.fr_inferred', exp_unknown: 'score.flag.exp_unknown', contract_unknown: 'score.flag.contract_unknown',
  fr_unknown: 'score.flag.fr_unknown', location_unknown: 'score.flag.location_unknown',
  fr_preferred_gap: 'score.flag.fr_preferred_gap', overqualified: 'score.flag.overqualified',
};
export const RESULT = { inserted: 'offers.add.result.inserted', inserted_possible_duplicate: 'offers.add.result.inserted_possible_duplicate', merged: 'offers.add.result.merged', seen_again: 'offers.add.result.seen_again', reposted: 'offers.add.result.reposted' };

// ---------- candidatures (étape 06) ----------
export const CHANNEL = { company_site: 'channel.company_site', easy_apply: 'channel.easy_apply', email: 'channel.email', recruiter: 'channel.recruiter', referral: 'channel.referral', linkedin: 'channel.linkedin', other: 'channel.other' };
export const OUTCOME = { language: 'outcome.language', experience: 'outcome.experience', profile_mismatch: 'outcome.profile_mismatch', position_filled: 'outcome.position_filled', salary: 'outcome.salary', location: 'outcome.location', work_authorization: 'outcome.work_authorization', no_feedback: 'outcome.no_feedback', accepted_other_offer: 'outcome.accepted_other_offer', role_mismatch: 'outcome.role_mismatch', other: 'outcome.other' };
export const OUTCOME_BY = { employer: 'outcome.by.employer', candidate: 'outcome.by.candidate' };
export const EVENT = { status_change: 'event.status_change', applied: 'event.applied', follow_up_sent: 'event.follow_up_sent', response_received: 'event.response_received', interview_scheduled: 'event.interview_scheduled', interview_done: 'event.interview_done', thank_you_sent: 'event.thank_you_sent', offer_received: 'event.offer_received', rejection: 'event.rejection', call: 'event.call', email: 'event.email', linkedin_message: 'event.linkedin_message', meeting: 'event.meeting', note: 'event.note' };
export const INTERVIEW_FORMAT = { phone: 'interview.format.phone', video: 'interview.format.video', onsite: 'interview.format.onsite' };
export const COLUMN = { follow_up_due: 'pipeline.col.follow_up_due', to_apply: 'pipeline.col.to_apply', applied: 'pipeline.col.applied', interview: 'pipeline.col.interview', offer: 'pipeline.col.offer', rejected: 'pipeline.col.rejected', closed: 'pipeline.col.closed' };
export const LETTER_STATUS = { draft: 'letter.draft', final: 'letter.final', sent: 'letter.sent' };
export const LETTER_SOURCE = { alert: 'letter.source.alert', ai: 'letter.source.ai', manual: 'letter.source.manual' };

/** Libellé traduit d'une valeur ; valeur inconnue → la valeur brute ; absente → « non précisé ». */
export function lbl(map, value) {
  if (value == null || value === '') return t('field.unknown');
  return map[value] ? t(map[value]) : String(value);
}
