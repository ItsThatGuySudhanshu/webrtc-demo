const socket = io();

const startButton = document.getElementById('startButton');
const callButton = document.getElementById('callButton');
const hangupButton = document.getElementById('hangupButton');
const localAudio = document.getElementById('localAudio');
const remoteAudio = document.getElementById('remoteAudio');
const statusDiv = document.getElementById('status');

let localStream;
let peerConnection;

const configuration = {};

startButton.addEventListener('click', start);
callButton.addEventListener('click', call);
hangupButton.addEventListener('click', hangup);

async function start() {
    startButton.disabled = true;
    try {
        statusDiv.innerText = 'Requesting microphone access...';
        localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        localAudio.srcObject = localStream;
        callButton.disabled = false;
        statusDiv.innerText = 'Microphone active. Ready to call.';
    } catch (e) {
        console.error('Error accessing media devices.', e);
        statusDiv.innerText = `Error: ${e.message}`;
        startButton.disabled = false;
    }
}

async function call() {
    callButton.disabled = true;
    hangupButton.disabled = false;
    statusDiv.innerText = 'Starting call...';
    createPeerConnection();

    // Add local tracks to the connection
    localStream.getTracks().forEach(track => {
        peerConnection.addTrack(track, localStream);
    });

    try {
        const offer = await peerConnection.createOffer();
        await peerConnection.setLocalDescription(offer);
        socket.emit('message', { type: 'offer', sdp: offer.sdp });
        statusDiv.innerText = 'Offer sent, waiting for answer...';
    } catch (e) {
        console.error('Error creating offer:', e);
    }
}

function hangup() {
    if (peerConnection) {
        peerConnection.close();
        peerConnection = null;
    }
    localAudio.srcObject = null;
    remoteAudio.srcObject = null;
    if (localStream) {
        localStream.getTracks().forEach(track => track.stop());
        localStream = null;
    }
    startButton.disabled = false;
    callButton.disabled = true;
    hangupButton.disabled = true;
    socket.emit('message', { type: 'bye' });
    statusDiv.innerText = 'Call ended.';
}

function createPeerConnection() {
    peerConnection = new RTCPeerConnection(configuration);

    peerConnection.onicecandidate = (event) => {
        if (event.candidate) {
            socket.emit('message', {
                type: 'candidate',
                candidate: event.candidate.candidate,
                sdpMid: event.candidate.sdpMid,
                sdpMLineIndex: event.candidate.sdpMLineIndex
            });
        }
    };

    peerConnection.ontrack = (event) => {
        remoteAudio.srcObject = event.streams[0];
        statusDiv.innerText = 'Connected! Audio streaming.';
    };
    
    peerConnection.onconnectionstatechange = () => {
        if (peerConnection) {
            statusDiv.innerText = `Connection state: ${peerConnection.connectionState}`;
            if (peerConnection.connectionState === 'disconnected' || peerConnection.connectionState === 'failed') {
                hangupButton.disabled = true;
                callButton.disabled = false;
            }
        }
    }
}

// Handle signaling messages from the server
socket.on('message', async (message) => {
    if (message.type === 'offer') {
        if (!peerConnection) createPeerConnection();
        
        // If we don't have local stream, try to get it
        if (!localStream) {
            try {
                localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
                localAudio.srcObject = localStream;
            } catch(e) {
                console.error("Could not get media for incoming call", e);
                return;
            }
        }
        
        localStream.getTracks().forEach(track => {
            peerConnection.addTrack(track, localStream);
        });

        await peerConnection.setRemoteDescription(new RTCSessionDescription(message));
        const answer = await peerConnection.createAnswer();
        await peerConnection.setLocalDescription(answer);
        socket.emit('message', { type: 'answer', sdp: answer.sdp });
        
        hangupButton.disabled = false;
        callButton.disabled = true;
        startButton.disabled = true;
        statusDiv.innerText = 'Received offer, sent answer.';
        
    } else if (message.type === 'answer') {
        if (peerConnection) {
            await peerConnection.setRemoteDescription(new RTCSessionDescription(message));
        }
    } else if (message.type === 'candidate') {
        if (peerConnection) {
            const candidate = new RTCIceCandidate({
                sdpMLineIndex: message.sdpMLineIndex,
                candidate: message.candidate,
                sdpMid: message.sdpMid
            });
            await peerConnection.addIceCandidate(candidate);
        }
    } else if (message.type === 'bye') {
        if (peerConnection) {
            peerConnection.close();
            peerConnection = null;
        }
        remoteAudio.srcObject = null;
        statusDiv.innerText = 'Remote user hung up.';
        hangupButton.disabled = true;
        callButton.disabled = false;
    }
});
