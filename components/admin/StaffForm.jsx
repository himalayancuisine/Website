import ActionForm, { SubmitButton } from '@/components/ActionForm';
import { saveStaff } from '@/app/admin/staff/actions';

export default function StaffForm({ s }) {
  return (
    <ActionForm action={saveStaff} resetOnSuccess={!s}>
      {s && <input type="hidden" name="id" value={s.id} />}
      <div className="grid2">
        <div className="field"><label>Name</label><input name="name" required maxLength={60} defaultValue={s?.name || ''} placeholder="Ram Thapa" autoComplete="off" /></div>
        <div className="field"><label>{s ? 'New PIN (leave empty to keep)' : 'PIN (4 to 6 digits)'}</label>
          <input name="pin" inputMode="numeric" pattern="[0-9]{4,6}" maxLength={6} required={!s} autoComplete="off" placeholder="e.g. 4829" />
          <span className="hint">Tell the employee their PIN. It is not shown again.</span></div>
      </div>
      <SubmitButton className="btn sm">{s ? 'Save' : 'Add employee'}</SubmitButton>
    </ActionForm>
  );
}
