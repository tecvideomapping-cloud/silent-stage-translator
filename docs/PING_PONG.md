# Silent Stage · Ping-pong online

## Etapa implementada

Interface responsiva em `/ping-pong.html`, com o visual aprovado em claro e escuro. Conversa em dois aparelhos ou por seleção de interlocutor no mesmo aparelho; texto e captura de microfone por turnos de até 30 segundos; original e tradução; reprodução de voz por mensagem; conexão por QR Code dentro da aplicação, compartilhamento de convite ou código digitado. Não há áudio ou texto fictício em execução normal.

O leitor usa câmera traseira quando disponível e jsQR 1.4.0 distribuído junto com a aplicação (licença Apache-2.0 em `public/vendor/jsQR-LICENSE.txt`). Os quadros são decodificados no aparelho, sem upload. A câmera é solicitada ao tocar em Ler QR Code e desligada ao reconhecer, fechar, sair ou ocultar a página. HTTPS é obrigatório fora de localhost. Convites são aceitos apenas do mesmo serviço; um QR externo nunca abre uma URL arbitrária.

## Liberação controlada

O recurso permanece fechado por padrão. Configurar `PING_PONG_ENABLED=true` no ambiente de teste e informar IDs de clientes autorizados em `PING_PONG_TRIAL_CUSTOMERS`, separados por vírgula. São IDs internos do cadastro self-service, não e-mails, senhas nem IDs do cliente legado. Em produção não habilitar acesso amplo antes de concluir cobrança e testes físicos.

Também é aceito registro interno `pingpong_entitlement`, chave igual ao ID do cliente, com `status: active` e `expiresAt` em milissegundos. Não existe endpoint público para gerar esse direito: a próxima etapa deve vinculá-lo exclusivamente a compras verificadas ou autorização administrativa. Pacotes de eventos não conferem acesso automaticamente.

Criar conversa exige sessão de cliente e CSRF existentes. Convidado acessa somente a conversa por um token aleatório de 256 bits, armazenado nesta aba; no servidor fica apenas seu hash. Não colocar token em URL. Convite de oito caracteres dura dez minutos e é de uso único. Até três conversas simultâneas por responsável, duas pessoas em cada uma. Tradução usa reserva de turno transacional compartilhada entre instâncias e idempotência por identificador de fala.

Últimos 60 trechos ficam no banco por até duas horas e são removidos ao encerrar a conversa. Limpeza de registros expirados é executada a cada minuto quando habilitado, inclusive após reiniciar. Áudio recebido não é persistido pelo módulo; provedores de IA têm suas próprias políticas. Histórico permanente e offline não foram implementados. Síntese reutiliza o cache de voz existente no servidor; revisar retenção e política de provedores antes do lançamento público.

## Motores

Reconhecimento usa Groq ou OpenAI, com alternativa Deepgram, conforme chaves existentes. Tradução e síntese reutilizam os motores do Silent Stage, separados das salas públicas de eventos. Uma falha de tradução não entrega texto original como se fosse tradução. Voz usa perfil estável `male_deep`; seleção individual de timbre será adicionada na etapa nativa. O navegador pode exigir toque em Ouvir tradução para permitir reprodução.

## Verificações e limites atuais

Testes automatizados cobrem acesso, autorização, expiração, idempotência, concorrência entre duas instâncias, encerramento durante processamento, falha de provedor e liberação da câmera durante permissão pendente. Teste de navegador utiliza duas sessões independentes, QR real lido por câmera simulada, captura MediaRecorder e envio nos dois sentidos. Provedores de reconhecimento, tradução e voz são substituídos por respostas controladas nesses testes; não representam medição de latência ou qualidade real.

## Próximas etapas

1. Validação em Android e iPhone físicos com câmera, microfone, reprodução e redes móveis reais, incluindo interrupção por ligação e troca de rede.
2. Projeto nativo Android/iOS com permissões e ciclo de áudio próprios, pareamento confirmado pelos dois interlocutores e acabamento frente a frente com orientação oposta.
3. StoreKit e Google Play Billing: catálogo da loja, preço localizado, validação no servidor, restauração, expiração, cancelamento e notificações. Nenhuma compra ou assinatura é simulada como válida; a versão atual apenas informa que compras estão em preparação.
4. Consentimentos, privacidade, exclusão de conta, testes nas lojas e publicação assinada. Offline permanece para uma segunda fase.

Nenhum APK, AAB ou IPA foi gerado nesta etapa. Não houve publicação no Railway ou nas lojas.
