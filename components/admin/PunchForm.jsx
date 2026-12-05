import ActionForm, { SubmitButton } from '@/components/ActionForm';
import DeleteButton from './DeleteButton';
import { savePunch, deletePunch } from '@/app/admin/staff/actions';

// Add a shift, edit one, or fill in a missing clock-out. Times are restaurant time.
export default function PunchForm({ punch, staff, date, tin, tout }) {
  return (
    <ActionForm action={savePunch} resetOnSuccess={!punch}>
      {punch && <input type="hidden" name="id" value={punch.id} />}
      <div className="grid2">
        {!punch && (
          <div className="field"><label>Employee</label>
            <select name="staff_id" required defaultValue=""><option value="" disabled>Choose...</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </div>
        )}
        <div className="field"><label>Date (day of clock-in)</label><input type="date" name="date" required defaultValue={date || ''} /></div>
        <div className="field"><label>Clock in</label><input type="time" name="in" required defaultValue={tin || ''} /></div>
        <div className="field"><label>Clock out</label><input type="time" name="out" defaultValue={tout || ''} /><span className="hint">Leave empty if still working. A time earlier than clock-in counts as after midnight.</span></div>
      </div>
      <div className="row">
        <SubmitButton className="btn sm">{punch ? 'Save times' : 'Add shift'}</SubmitButton>
        {punch && <DeleteButton action={deletePunch} id={punch.id} label="Delete shift" confirmText="Delete this shift? Its hours are removed from the timesheet." />}
      </div>
    </ActionForm>
  );
}
