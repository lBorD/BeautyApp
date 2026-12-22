// Avisa as telas abertas que um atendimento mudou em outra tela. A Agenda nao
// recarrega ao voltar ao foco, entao a tela de confirmacao pelo WhatsApp (#159)
// publica aqui o atendimento atualizado, e o card mostra "Confirmada" na hora.
const listeners = new Set();

export const subscribeAppointmentUpdates = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const publishAppointmentUpdate = (appointment) => {
  if (!appointment || appointment.id === undefined || appointment.id === null) {
    return;
  }

  listeners.forEach((listener) => listener(appointment));
};
