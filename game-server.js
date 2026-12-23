'use strict';

const zmq = require('zeromq/v5-compat');
const socket = zmq.socket('rep');
socket.linger = 1000;
let low;
let high;
let answer;
let attempts = 0;
let started = false;
let closed = false;
let timer;

function close(code = 0) {
  if (closed) return;
  closed = true;
  clearTimeout(timer);
  socket.close();
  process.exitCode = code;
}

function fail(error) {
  console.error('Ошибка:', error.message);
  close(1);
}

function reply(message, finish = false) {
  console.log('Сервер →', JSON.stringify(message));
  // Закрываем сокет после передачи ответа; linger даёт очереди время отправиться.
  socket.send(JSON.stringify(message), 0, error => {
    if (error) fail(error);
    else if (finish) close();
  });
}

socket.on('error', fail);
process.on('SIGINT', () => close(130));
process.on('SIGTERM', () => close(143));

socket.on('message', data => {
  clearTimeout(timer);
  console.log('Клиент →', data.toString());
  try {
    const message = JSON.parse(data.toString());
    if (!message || typeof message !== 'object') throw new Error('Ожидается JSON-объект.');
    if (!started) {
      // Регулярное выражение поддерживает и отрицательные границы: -10--1.
      const match = typeof message.range === 'string' && message.range.match(/^(-?\d+)-(-?\d+)$/);
      if (!match) throw new Error('Ожидается {range:"min-max"}.');
      low = Number(match[1]);
      high = Number(match[2]);
      if (!Number.isSafeInteger(low) || !Number.isSafeInteger(high) ||
          low > high || !Number.isSafeInteger(high - low + 1)) {
        throw new Error('Некорректный диапазон.');
      }
      started = true;
    } else if (message.hint === 'correct') {
      console.log(`Победа! Число ${answer}, попыток: ${attempts}.`);
      reply({ status: 'won' }, true);
      return;
    } else if (message.hint === 'more') {
      low = answer + 1;
    } else if (message.hint === 'less') {
      high = answer - 1;
    } else {
      throw new Error('Ожидается hint: more, less или correct.');
    }

    if (low > high) throw new Error('Подсказки противоречат диапазону.');
    // Отбрасываем проверенную половину; границы включительные.
    answer = low + Math.floor((high - low) / 2);
    attempts += 1;
    reply({ answer });
    timer = setTimeout(() => fail(new Error('Клиент не отвечает в течение 30 секунд.')), 30000);
  } catch (error) {
    // REP отвечает даже на неверный запрос, сохраняя порядок recv → send.
    reply({ error: error.message });
    if (started) {
      timer = setTimeout(() => fail(new Error('Игра прервана клиентом.')), 30000);
    }
  }
});

socket.bind('tcp://127.0.0.1:3000', error => {
  if (error) fail(error);
  else console.log('Готов к игре...');
});