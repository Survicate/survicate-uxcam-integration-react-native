import Survicate, {
  SurvicateIntegrations,
  type QuestionAnsweredEvent,
} from '@survicate/react-native-survicate';
import { AppState } from 'react-native';
import RNUxcam from 'react-native-ux-cam';

const PROVIDER_NAME = 'uxcam';
const SESSION_URL_DELAY_MS = 2000;

declare module '@survicate/react-native-survicate' {
  interface SurvicateIntegrations {
    addUXCamIntegration(): () => void;
  }
}

function logAnswer(event: QuestionAnsweredEvent): void {
  RNUxcam.logEvent('survicate.Questionanswered', {
    answer: event.answer.value ?? '',
    question: event.question,
    question_type: event.answer.type,
    response_uuid: event.responseUuid,
    visitor_uuid: event.visitorUuid,
    survey_id: event.surveyId,
    survey_name: event.surveyName,
    response_url: event.panelAnswerUrl,
  });
}

async function getSessionUrl(): Promise<string | null> {
  try {
    return (await RNUxcam.urlForCurrentSession()) ?? null;
  } catch {
    return null;
  }
}

SurvicateIntegrations.prototype.addUXCamIntegration = function (): () => void {
  let isActive = true;
  let latestRequest = 0;
  let verificationTimer: ReturnType<typeof setTimeout> | undefined;

  const clearSessionUrl = () => {
    latestRequest++;
    Survicate.setIntegrationPayload(PROVIDER_NAME, {});
  };

  const refreshSessionUrl = async () => {
    const request = ++latestRequest;
    const url = await getSessionUrl();
    if (isActive && request === latestRequest) {
      Survicate.setIntegrationPayload(
        PROVIDER_NAME,
        url ? { uxcam_url: url } : {}
      );
    }
  };

  const removeIntegration = Survicate.addIntegration({
    providerName: PROVIDER_NAME,
    onSurveyDisplayed: refreshSessionUrl,
    onQuestionAnswered: (event) => {
      logAnswer(event);
      refreshSessionUrl();
    },
  });
  const verificationListener = RNUxcam.addVerificationListener?.(() => {
    refreshSessionUrl();
    clearTimeout(verificationTimer);
    verificationTimer = setTimeout(refreshSessionUrl, SESSION_URL_DELAY_MS);
  });
  const appStateListener = AppState.addEventListener('change', (state) => {
    if (state === 'background') {
      clearTimeout(verificationTimer);
      clearSessionUrl();
    } else if (state === 'active') {
      refreshSessionUrl();
    }
  });
  refreshSessionUrl();

  return () => {
    isActive = false;
    clearTimeout(verificationTimer);
    verificationListener?.remove?.();
    appStateListener.remove();
    removeIntegration();
  };
};
