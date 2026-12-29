import Survicate from '@survicate/react-native-survicate';
import { AppState } from 'react-native';
import RNUxcam from 'react-native-ux-cam';
import '../index';

jest.mock('@survicate/react-native-survicate', () => {
  class SurvicateIntegrations {}
  return {
    __esModule: true,
    SurvicateIntegrations,
    default: {
      integrations: new SurvicateIntegrations(),
      addIntegration: jest.fn(),
      setIntegrationPayload: jest.fn(),
    },
  };
});

jest.mock('react-native-ux-cam', () => ({
  __esModule: true,
  default: {
    logEvent: jest.fn(),
    urlForCurrentSession: jest.fn(),
    addVerificationListener: jest.fn(),
  },
}));

const addIntegration = Survicate.addIntegration as jest.Mock;
const setIntegrationPayload = Survicate.setIntegrationPayload as jest.Mock;
const urlForCurrentSession = RNUxcam.urlForCurrentSession as jest.Mock;
const addVerificationListener = RNUxcam.addVerificationListener as jest.Mock;

const answeredEvent = {
  surveyId: 'survey-id',
  surveyName: 'Survey',
  visitorUuid: 'visitor-uuid',
  responseUuid: 'response-uuid',
  questionId: '1',
  question: 'How are you?',
  answer: { type: 'text', id: null, ids: [], value: 'Great' },
  panelAnswerUrl: 'https://panel.example/response',
};

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('addUXCamIntegration', () => {
  const removeIntegration = jest.fn();
  const removeVerificationListener = jest.fn();
  const removeAppStateListener = jest.fn();
  let addAppStateListener: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    jest.resetAllMocks();
    addIntegration.mockReturnValue(removeIntegration);
    addVerificationListener.mockReturnValue({
      remove: removeVerificationListener,
    });
    urlForCurrentSession.mockResolvedValue('https://uxcam.example/session');
    addAppStateListener = jest
      .spyOn(AppState, 'addEventListener')
      .mockReturnValue({ remove: removeAppStateListener });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('attaches the current session URL to answers', async () => {
    Survicate.integrations.addUXCamIntegration();
    await flush();

    expect(addIntegration.mock.calls[0][0].providerName).toBe('uxcam');
    expect(setIntegrationPayload).toHaveBeenCalledWith('uxcam', {
      uxcam_url: 'https://uxcam.example/session',
    });
  });

  it('refreshes the session URL when a survey is displayed', async () => {
    Survicate.integrations.addUXCamIntegration();
    await flush();

    urlForCurrentSession.mockResolvedValue('https://uxcam.example/second');
    addIntegration.mock.calls[0][0].onSurveyDisplayed({ surveyId: '1' });
    await flush();

    expect(setIntegrationPayload).toHaveBeenLastCalledWith('uxcam', {
      uxcam_url: 'https://uxcam.example/second',
    });
  });

  it('reads the session URL as soon as UXCam verifies a session', async () => {
    urlForCurrentSession.mockResolvedValue('');
    Survicate.integrations.addUXCamIntegration();
    await flush();

    urlForCurrentSession.mockResolvedValue('https://uxcam.example/verified');
    addVerificationListener.mock.calls[0][0]({ success: true });
    await flush();

    expect(setIntegrationPayload).toHaveBeenLastCalledWith('uxcam', {
      uxcam_url: 'https://uxcam.example/verified',
    });
  });

  it('reads the session URL again two seconds after UXCam verifies a session', async () => {
    urlForCurrentSession.mockResolvedValue('');
    Survicate.integrations.addUXCamIntegration();
    await flush();

    addVerificationListener.mock.calls[0][0]({ success: true });
    await flush();
    urlForCurrentSession.mockResolvedValue('https://uxcam.example/verified');
    jest.advanceTimersByTime(1999);
    await flush();
    expect(setIntegrationPayload).toHaveBeenLastCalledWith('uxcam', {});

    jest.advanceTimersByTime(1);
    await flush();
    expect(setIntegrationPayload).toHaveBeenLastCalledWith('uxcam', {
      uxcam_url: 'https://uxcam.example/verified',
    });
  });

  it('keeps the delayed read when the app goes to the background', async () => {
    Survicate.integrations.addUXCamIntegration();
    await flush();
    addVerificationListener.mock.calls[0][0]({ success: true });
    await flush();

    addAppStateListener.mock.calls[0][1]('background');
    urlForCurrentSession.mockResolvedValue('https://uxcam.example/verified');
    jest.advanceTimersByTime(2000);
    await flush();

    expect(setIntegrationPayload).toHaveBeenLastCalledWith('uxcam', {
      uxcam_url: 'https://uxcam.example/verified',
    });
  });

  it('cancels the delayed read when the integration is removed', async () => {
    const remove = Survicate.integrations.addUXCamIntegration();
    await flush();
    addVerificationListener.mock.calls[0][0]({ success: true });

    remove();
    jest.advanceTimersByTime(2000);
    await flush();

    expect(urlForCurrentSession).toHaveBeenCalledTimes(2);
  });

  it('clears the session URL when UXCam has no active session', async () => {
    urlForCurrentSession.mockRejectedValue(new Error('no url'));

    Survicate.integrations.addUXCamIntegration();
    await flush();

    expect(setIntegrationPayload).toHaveBeenLastCalledWith('uxcam', {});
  });

  it('ignores a session URL that arrives after a newer one', async () => {
    let resolveFirst: (url: string) => void = () => {};
    urlForCurrentSession.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFirst = resolve;
      })
    );
    Survicate.integrations.addUXCamIntegration();
    addIntegration.mock.calls[0][0].onSurveyDisplayed({ surveyId: '1' });
    await flush();
    resolveFirst('https://uxcam.example/stale');
    await flush();

    expect(setIntegrationPayload).toHaveBeenCalledTimes(1);
    expect(setIntegrationPayload).toHaveBeenCalledWith('uxcam', {
      uxcam_url: 'https://uxcam.example/session',
    });
  });

  it('keeps the session URL in the background and refreshes it when the app is active again', async () => {
    Survicate.integrations.addUXCamIntegration();
    await flush();
    const onAppStateChange = addAppStateListener.mock.calls[0][1];

    onAppStateChange('background');
    await flush();
    expect(setIntegrationPayload).toHaveBeenCalledTimes(1);
    expect(setIntegrationPayload).toHaveBeenLastCalledWith('uxcam', {
      uxcam_url: 'https://uxcam.example/session',
    });

    urlForCurrentSession.mockResolvedValue('https://uxcam.example/new');
    onAppStateChange('active');
    await flush();
    expect(setIntegrationPayload).toHaveBeenLastCalledWith('uxcam', {
      uxcam_url: 'https://uxcam.example/new',
    });
  });

  it('works when the UXCam SDK has no verification listener', () => {
    addVerificationListener.mockReturnValue(undefined);

    const remove = Survicate.integrations.addUXCamIntegration();

    expect(remove).not.toThrow();
    expect(removeIntegration).toHaveBeenCalledTimes(1);
  });

  it('logs answers as UXCam events', () => {
    Survicate.integrations.addUXCamIntegration();
    addIntegration.mock.calls[0][0].onQuestionAnswered(answeredEvent);

    expect(RNUxcam.logEvent).toHaveBeenCalledWith(
      'survicate.Questionanswered',
      {
        answer: 'Great',
        question: 'How are you?',
        question_type: 'text',
        response_uuid: 'response-uuid',
        visitor_uuid: 'visitor-uuid',
        survey_id: 'survey-id',
        survey_name: 'Survey',
        response_url: 'https://panel.example/response',
      }
    );
  });

  it('logs an empty string when the answer has no value', () => {
    Survicate.integrations.addUXCamIntegration();
    addIntegration.mock.calls[0][0].onQuestionAnswered({
      ...answeredEvent,
      answer: { ...answeredEvent.answer, value: null },
    });

    expect((RNUxcam.logEvent as jest.Mock).mock.calls[0][1].answer).toBe('');
  });

  it('removes its listeners and stops updating the session URL', async () => {
    const remove = Survicate.integrations.addUXCamIntegration();
    remove();
    await flush();

    expect(removeIntegration).toHaveBeenCalledTimes(1);
    expect(removeVerificationListener).toHaveBeenCalledTimes(1);
    expect(removeAppStateListener).toHaveBeenCalledTimes(1);
    expect(setIntegrationPayload).not.toHaveBeenCalled();
  });
});
