/** latest scored round per participant (a finished round without any topic has no result, as on the student page), limited to one course ($1) and its game */
export const LATEST_IN_COURSE = `
  latest as (
    select distinct on (a.participant_id) a.participant_id, a.id as attempt_id, a.completed_at
    from attempt a
    join attempt_result ar on ar.attempt_id = a.id
    join activity ac on ac.id = a.activity_id
    join enrollment e on e.participant_id = a.participant_id
    join course c on c.id = e.course_id and c.game_id = ac.game_id
    where a.status = 'completed' and e.course_id = $1
    order by a.participant_id, a.completed_at desc, a.id desc
  )`;
