import React, { useState, useEffect } from 'react';
import { AlertTriangle, RefreshCw, Trash2, ShieldAlert, ArrowRight, ArrowLeft, Lock, CheckCircle2 } from 'lucide-react';
import { Modal } from '../ui/Modal.jsx';
import { Button } from '../ui/Button.jsx';
import { Input } from '../ui/Input.jsx';
import { Spinner } from '../ui/Spinner.jsx';
import { adminService } from '../../services/adminService.js';

export const HardDeleteSchoolModal = ({ isOpen, onClose, school, onSuccess }) => {
  const [step, setStep] = useState(1); // 1: Identity Confirmation, 2: Captcha & Phrase

  // Step 1 Form Data
  const [inputName, setInputName] = useState('');
  const [inputCode, setInputCode] = useState('');

  // Step 2 Captcha & Phrase Data
  const [captchaData, setCaptchaData] = useState(null);
  const [loadingCaptcha, setLoadingCaptcha] = useState(false);
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [confirmPhrase, setConfirmPhrase] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);

  // Reset state when modal opens/closes or school changes
  useEffect(() => {
    if (isOpen && school) {
      setStep(1);
      setInputName('');
      setInputCode('');
      setCaptchaData(null);
      setCaptchaAnswer('');
      setConfirmPhrase('');
      setErrorMessage(null);
    }
  }, [isOpen, school]);

  const fetchCaptcha = async () => {
    if (!school?.id) return;
    setLoadingCaptcha(true);
    setErrorMessage(null);
    try {
      const res = await adminService.getHardDeleteCaptcha(school.id);
      if (res.success && res.data) {
        setCaptchaData(res.data);
      }
    } catch (err) {
      setErrorMessage(err.message || 'Failed to fetch CAPTCHA verification challenge');
    } finally {
      setLoadingCaptcha(false);
    }
  };

  const handleGoToStep2 = () => {
    if (inputName.trim() !== school?.name) {
      setErrorMessage('School name does not match target school name.');
      return;
    }
    if (inputCode.trim() !== school?.code) {
      setErrorMessage('School code does not match target school code.');
      return;
    }

    setErrorMessage(null);
    setStep(2);
    fetchCaptcha();
  };

  const handleHardDeleteSubmit = async (e) => {
    e.preventDefault();
    if (!school?.id || !captchaData?.captchaToken) return;

    if (confirmPhrase.trim() !== 'PERMANENTLY DELETE') {
      setErrorMessage('Confirmation phrase must be PERMANENTLY DELETE.');
      return;
    }

    if (!captchaAnswer.trim()) {
      setErrorMessage('Please enter the CAPTCHA verification answer.');
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const payload = {
        confirmSchoolName: inputName.trim(),
        confirmSchoolCode: inputCode.trim(),
        confirmPhrase: confirmPhrase.trim(),
        captchaToken: captchaData.captchaToken,
        captchaAnswer: captchaAnswer.trim(),
      };

      const res = await adminService.hardDeleteSchool(school.id, payload);
      if (res.success) {
        if (onSuccess) onSuccess(res.message || `School ${school.name} deleted permanently.`);
        onClose();
      }
    } catch (err) {
      setErrorMessage(err.message || 'Hard deletion failed. Check your verification answers.');
      // Refresh CAPTCHA on failure
      fetchCaptcha();
      setCaptchaAnswer('');
    } finally {
      setSubmitting(false);
    }
  };

  const isStep1Valid = inputName.trim() === school?.name && inputCode.trim() === school?.code;

  return (
    <Modal
      isOpen={isOpen}
      onClose={submitting ? () => {} : onClose}
      title={
        <div className="flex items-center gap-2.5 text-rose-700 font-black text-sm sm:text-base">
          <div className="w-7 h-7 rounded-lg bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-4 h-4" />
          </div>
          <span>Permanent Tenant Purge: {school?.name}</span>
        </div>
      }
    >
      <div className="space-y-4 text-xs font-sans">
        {/* Urgent Warning Banner */}
        <div className="bg-rose-50 border border-rose-200 text-rose-900 p-4 rounded-xl leading-relaxed space-y-2">
          <div className="font-extrabold flex items-center gap-1.5 text-rose-700 uppercase tracking-wider text-[11px]">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>High Risk Operation &bull; Irreversible Data Deletion</span>
          </div>
          <p className="text-slate-700">
            This action will <strong className="text-rose-800">permanently delete all institutional data</strong> for{' '}
            <strong className="underline decoration-rose-400 font-mono text-slate-900">{school?.name}</strong> ({school?.code}). This cannot be undone.
          </p>
          <div className="pt-1 text-[11px] text-rose-800/90 font-medium grid grid-cols-1 sm:grid-cols-2 gap-1">
            <span>&bull; Student & Staff Profiles</span>
            <span>&bull; Fee Receipts & Financial Ledgers</span>
            <span>&bull; Hostel Facilities & Rooms</span>
            <span>&bull; Subscriptions & User Credentials</span>
          </div>
        </div>

        {errorMessage && (
          <div className="bg-rose-100/90 border border-rose-300 text-rose-900 px-3.5 py-2.5 rounded-lg text-xs font-semibold">
            {errorMessage}
          </div>
        )}

        {/* Step Progress Header */}
        <div className="grid grid-cols-2 gap-2 border-b border-slate-100 pb-3">
          <div
            className={`p-2 rounded-lg text-center font-bold text-xs transition-all ${
              step === 1 ? 'bg-rose-100/60 text-rose-700 border border-rose-200' : 'bg-slate-50 text-slate-400'
            }`}
          >
            1. Identity Check
          </div>
          <div
            className={`p-2 rounded-lg text-center font-bold text-xs transition-all ${
              step === 2 ? 'bg-rose-100/60 text-rose-700 border border-rose-200' : 'bg-slate-50 text-slate-400'
            }`}
          >
            2. CAPTCHA & Phrase
          </div>
        </div>

        {/* STEP 1: Identity Confirmation */}
        {step === 1 && (
          <div className="space-y-4 pt-1">
            <p className="text-slate-600 leading-relaxed text-xs">
              Confirm your target tenant by typing the exact <strong>School Name</strong> and <strong>School Code</strong>.
            </p>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-slate-400 uppercase text-[10px] font-bold">Target School</span>
                <span className="font-bold text-slate-900">{school?.name}</span>
              </div>
              <div className="flex justify-between items-center border-t border-slate-200/60 pt-1.5">
                <span className="text-slate-400 uppercase text-[10px] font-bold">Target Code</span>
                <span className="font-mono font-bold text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200">{school?.code}</span>
              </div>
            </div>

            <Input
              label={`Type Exact School Name: "${school?.name}" *`}
              placeholder="Type school name"
              value={inputName}
              onChange={(e) => setInputName(e.target.value)}
              autoComplete="off"
            />

            <Input
              label={`Type Exact School Code: "${school?.code}" *`}
              placeholder="Type school code"
              value={inputCode}
              onChange={(e) => setInputCode(e.target.value)}
              autoComplete="off"
            />

            <div className="mt-6 flex justify-end gap-2.5 pt-4 border-t border-slate-100">
              <Button variant="outline" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                icon={ArrowRight}
                disabled={!isStep1Valid}
                onClick={handleGoToStep2}
              >
                Proceed to Security Check
              </Button>
            </div>
          </div>
        )}

        {/* STEP 2: CAPTCHA & Confirmation Phrase */}
        {step === 2 && (
          <form onSubmit={handleHardDeleteSubmit} autoComplete="off" className="space-y-4 pt-1">
            <p className="text-slate-600 leading-relaxed text-xs">
              Solve the mathematical security puzzle and type the exact confirmation phrase below.
            </p>

            {/* CAPTCHA Card */}
            <div className="p-4 bg-slate-950 text-white rounded-xl border border-slate-800 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase text-slate-400 tracking-wider flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-rose-400" />
                  Dynamic Security Challenge
                </span>
                <button
                  type="button"
                  onClick={fetchCaptcha}
                  disabled={loadingCaptcha}
                  className="text-xs text-slate-300 hover:text-white flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 px-2.5 py-1 rounded-md transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingCaptcha ? 'animate-spin' : ''}`} />
                  <span>Refresh Challenge</span>
                </button>
              </div>

              {loadingCaptcha ? (
                <div className="py-4 flex justify-center">
                  <Spinner size="sm" label="Generating fresh challenge..." />
                </div>
              ) : captchaData ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 bg-slate-900 rounded-lg border border-slate-800 text-center">
                    <span className="text-[10px] text-slate-400 uppercase font-bold block mb-1">Math Question</span>
                    <span className="text-xl font-mono font-black text-amber-400 tracking-wider">
                      {captchaData.mathQuestion} = ?
                    </span>
                  </div>
                  <div className="p-3 bg-slate-900 rounded-lg border border-slate-800 text-center">
                    <span className="text-[10px] text-slate-400 uppercase font-bold block mb-1">Challenge Code</span>
                    <span className="text-lg font-mono font-bold text-emerald-400 tracking-wider">
                      {captchaData.captchaCode || captchaData.code || 'SECURE'}
                    </span>
                  </div>
                </div>
              ) : null}
            </div>

            <Input
              label="Enter Answer to Math Puzzle *"
              placeholder="e.g. 14"
              type="number"
              value={captchaAnswer}
              onChange={(e) => setCaptchaAnswer(e.target.value)}
              required
              autoComplete="off"
            />

            <div>
              <Input
                label='Type Confirmation Phrase: "PERMANENTLY DELETE" *'
                placeholder="PERMANENTLY DELETE"
                value={confirmPhrase}
                onChange={(e) => setConfirmPhrase(e.target.value)}
                required
                autoComplete="off"
              />
              <span className="text-[10px] text-slate-400 block mt-1">
                Must match <strong>PERMANENTLY DELETE</strong> in uppercase letters.
              </span>
            </div>

            <div className="mt-6 flex justify-between items-center gap-3 pt-4 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                size="sm"
                icon={ArrowLeft}
                onClick={() => setStep(1)}
                disabled={submitting}
              >
                Back to Step 1
              </Button>
              <Button
                type="submit"
                variant="danger"
                size="sm"
                icon={Trash2}
                loading={submitting}
                loadingText="Purging Tenant..."
                disabled={confirmPhrase.trim() !== 'PERMANENTLY DELETE' || !captchaAnswer.trim() || submitting}
              >
                Confirm Permanent Delete
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
};
