(() => {
  'use strict';

  const APP = window.AMERICAN_DARTBALL_APP || {};
  const API = '/cloud-storage.php';
  const STORAGE_KEY = 'american-dartball:local-state';
  const TEAM = { ORANGE: 'orange', BLUE: 'blue' };
  const $ = id => document.getElementById(id);
  const DARTBOARD_ORDER = [20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5];

  const ROUTES = Object.freeze({
    11: Object.freeze({ upper:[6,13,4,18,1,20,5,12,9,14,11], lower:[6,10,15,2,17,3,19,7,16,8,11] }),
    6: Object.freeze({ upper:[11,14,9,12,5,20,1,18,4,13,6], lower:[11,8,16,7,19,3,17,2,15,10,6] })
  });

  let undoStack = [];
  let timerHandle = null;
  let state;
  let scoliaSocket = null;
  let lastScoliaDetection = '';
  let persistQueue = Promise.resolve();
  let activeSaveId = null;
  let storageEnabled = false;
  let archived = false;
  let savedGames = [];

  function initialState() {
    return {
      gameType:'american_dartball', quarter:1, status:'ready', timeout:false,
      quarterStartedAt:null, timeRemainingMs:15*60*1000,
      scores:{orange:0,blue:0}, activeTeam:TEAM.ORANGE, possession:TEAM.ORANGE,
      ballField:null, ballPosition:'none', ballCoordinates:null,
      attackingGoal:11, lane:'upper', losField:6, losStep:0,
      coinWinner:null, coinResolved:false,
      kickoffStage:null, kickoffMarkers:0, kickoffTarget:null, returnTeam:null,
      down:1, yardsToGo:10, phase:'coin', mode:'run', roundDarts:0,
      offenseHits:{}, offenseMarkerCount:0, offenseTarget:null, originalOffenseType:'run', offenseTeam:null,
      defenseHits:{}, defenseMarkerCount:0, bigPlayTarget:null, bigPlayMarkers:0,
      bigPlayAttacker:null, bigPlayAttackerHits:{}, bigPlayThrower:null,
      bigPlayOriginalOffense:null, bigPlayOriginalDefense:null, bigPlayOriginalAttackingGoal:null,
      bigPlayOriginalDown:1, bigPlayAllowPass:false,
      returnHits:{}, returnMarkers:0,
      kickoffHits:{}, kickoffTeam:null,
      fieldGoalKicker:null, fieldGoalNeeded:0, fieldGoalMarkers:0, fieldGoalOriginalAttackingGoal:null,
      continuationAllowed:false, continuationRunOnly:false,
      originalDownPreserved:true,
      extraPointScoringTeam:null, extraPointOriginalAttackingGoal:null, extraPointPoints:0,
      extraPointIsTwoPoint:false,
      extraPointOffenseResult:null, extraPointBigPlay:false, extraPointContinuation:false,
      extraPointWinner:null,
      history:[], eventNo:0
    };
  }

  function cleanState(raw) {
    const base = initialState();
    if (!raw || typeof raw !== 'object') return base;
    return {
      ...base, ...raw,
      quarter:Math.max(1,Math.min(4,Number(raw.quarter)||1)),
      status:['ready','playing','quarter-end','finished','overtime'].includes(raw.status)?raw.status:'ready',
      timeRemainingMs:Math.max(0,Math.min(15*60*1000,Number(raw.timeRemainingMs)||15*60*1000)),
      scores:{orange:Math.max(0,Number(raw.scores?.orange)||0),blue:Math.max(0,Number(raw.scores?.blue)||0)},
      activeTeam:raw.activeTeam===TEAM.BLUE?TEAM.BLUE:TEAM.ORANGE,
      possession:raw.possession===TEAM.ORANGE||raw.possession===TEAM.BLUE?raw.possession:null,
      ballField:raw.ballField==='bull'||raw.ballField===null?raw.ballField:(Number.isInteger(Number(raw.ballField))?Number(raw.ballField):null),
      ballPosition:typeof raw.ballPosition==='string'?raw.ballPosition:(raw.ballField==null?'none':'bull'),
      losField:raw.losField===null?null:(Number.isInteger(Number(raw.losField))?Number(raw.losField):6),
      losStep:Math.max(0,Math.min(11,Number(raw.losStep)||0)),
      coinWinner:raw.coinWinner===TEAM.ORANGE||raw.coinWinner===TEAM.BLUE?raw.coinWinner:null,
      coinResolved:Boolean(raw.coinResolved),
      down:Math.max(1,Math.min(4,Number(raw.down)||1)),
      yardsToGo:Math.max(0,Number(raw.yardsToGo)||10),
      roundDarts:Math.max(0,Math.min(3,Number(raw.roundDarts)||0)),
      offenseHits:raw.offenseHits&&typeof raw.offenseHits==='object'?raw.offenseHits:{},
      defenseHits:raw.defenseHits&&typeof raw.defenseHits==='object'?raw.defenseHits:{},
      returnHits:raw.returnHits&&typeof raw.returnHits==='object'?raw.returnHits:{},
      returnMarkers:Math.max(0,Number(raw.returnMarkers)||0),
      kickoffHits:raw.kickoffHits&&typeof raw.kickoffHits==='object'?raw.kickoffHits:{},
      kickoffTeam:raw.kickoffTeam===TEAM.ORANGE||raw.kickoffTeam===TEAM.BLUE?raw.kickoffTeam:null,
      fieldGoalKicker:raw.fieldGoalKicker===TEAM.ORANGE||raw.fieldGoalKicker===TEAM.BLUE?raw.fieldGoalKicker:null,
      fieldGoalNeeded:Math.max(0,Number(raw.fieldGoalNeeded)||0),
      fieldGoalMarkers:Math.max(0,Number(raw.fieldGoalMarkers)||0),
      fieldGoalOriginalAttackingGoal:raw.fieldGoalOriginalAttackingGoal===11||raw.fieldGoalOriginalAttackingGoal===6?raw.fieldGoalOriginalAttackingGoal:null,
      bigPlayTarget:raw.bigPlayTarget==='bull'?'bull':(raw.bigPlayTarget!==null&&raw.bigPlayTarget!==undefined&&Number.isInteger(Number(raw.bigPlayTarget))?Number(raw.bigPlayTarget):null),
      bigPlayMarkers:Math.max(0,Number(raw.bigPlayMarkers)||0),
      bigPlayAttacker:raw.bigPlayAttacker===TEAM.ORANGE||raw.bigPlayAttacker===TEAM.BLUE?raw.bigPlayAttacker:null,
      bigPlayAttackerHits:raw.bigPlayAttackerHits&&typeof raw.bigPlayAttackerHits==='object'?raw.bigPlayAttackerHits:{},
      bigPlayThrower:raw.bigPlayThrower===TEAM.ORANGE||raw.bigPlayThrower===TEAM.BLUE?raw.bigPlayThrower:null,
      bigPlayOriginalOffense:raw.bigPlayOriginalOffense===TEAM.ORANGE||raw.bigPlayOriginalOffense===TEAM.BLUE?raw.bigPlayOriginalOffense:null,
      bigPlayOriginalDefense:raw.bigPlayOriginalDefense===TEAM.ORANGE||raw.bigPlayOriginalDefense===TEAM.BLUE?raw.bigPlayOriginalDefense:null,
      bigPlayOriginalAttackingGoal:raw.bigPlayOriginalAttackingGoal===11||raw.bigPlayOriginalAttackingGoal===6?raw.bigPlayOriginalAttackingGoal:null,
      bigPlayOriginalDown:Math.max(1,Math.min(4,Number(raw.bigPlayOriginalDown)||1)),
      bigPlayAllowPass:Boolean(raw.bigPlayAllowPass),
      extraPointScoringTeam:raw.extraPointScoringTeam===TEAM.ORANGE||raw.extraPointScoringTeam===TEAM.BLUE?raw.extraPointScoringTeam:null,
      extraPointOriginalAttackingGoal:raw.extraPointOriginalAttackingGoal===11||raw.extraPointOriginalAttackingGoal===6?raw.extraPointOriginalAttackingGoal:null,
      extraPointPoints:Math.max(0,Number(raw.extraPointPoints)||0),
      extraPointIsTwoPoint:Boolean(raw.extraPointIsTwoPoint),
      extraPointOffenseResult:raw.extraPointOffenseResult&&typeof raw.extraPointOffenseResult==='object'?raw.extraPointOffenseResult:null,
      extraPointBigPlay:Boolean(raw.extraPointBigPlay),
      extraPointContinuation:Boolean(raw.extraPointContinuation),
      extraPointWinner:raw.extraPointWinner===TEAM.ORANGE||raw.extraPointWinner===TEAM.BLUE?raw.extraPointWinner:null,
      history:Array.isArray(raw.history)?raw.history.slice(-200):[],
      eventNo:Math.max(0,Number(raw.eventNo)||0)
    };
  }

  function snapshot() {
    undoStack.push(JSON.stringify(state));
    if (undoStack.length>100) undoStack.shift();
  }

  function teamName(team) { return team===TEAM.ORANGE?'Team Orange':'Team Blau'; }
  function fieldName(field) { return field==='bull'?'Bullseye':String(field); }
  function addHistory(text,type='event',team=state.activeTeam) {
    state.eventNo++;
    state.history.unshift({no:state.eventNo,text,type,team,at:new Date().toISOString()});
    state.history=state.history.slice(0,200);
  }

  function remainingMs() {
    if (state.status==='quarter-end'||state.status==='finished'||state.timeout||!state.quarterStartedAt) return state.timeRemainingMs;
    const elapsed=Date.now()-Date.parse(state.quarterStartedAt);
    return state.timeRemainingMs-Math.max(0,elapsed)*2;
  }

  function checkpointClock() {
    if (state.status==='playing'&&!state.timeout&&state.quarterStartedAt) {
      state.timeRemainingMs=remainingMs();
      state.quarterStartedAt=new Date().toISOString();
    }
  }

  function startClock() {
    if (state.status==='ready') state.status='playing';
    if (state.status==='playing'&&!state.timeout&&!state.quarterStartedAt) {
      state.quarterStartedAt=new Date().toISOString();
    }
  }

  function stopClock() {
    if (state.status==='playing'&&state.quarterStartedAt) state.timeRemainingMs=remainingMs();
    state.quarterStartedAt=null;
  }

  function clockShouldRun() {
    if (state.status!=='playing'||state.timeout) return false;
    switch (state.phase) {
      case 'regular':
      case 'continuation':
      case 'kickoffReturn':
      case 'fieldgoal':
      case 'pat':
      case '2pc':
      case 'extraContinuation':
        return state.roundDarts>=1;
      case 'defense':
      case 'patDefense':
      case '2pcDefense':
        return false;
      case 'kickoff':
      case 'kickoffSpecial':
        return false;
      case 'bigplay':
        return false;
      default:
        return false;
    }
  }

  function syncClock() {
    if (clockShouldRun()) startClock();
    else stopClock();
  }

  function parseHit(raw) {
    const original=String(raw||'').trim().toUpperCase().replace(/\s+/g,'');
    if (!original||['MISS','M','NONE','0'].includes(original)) return {kind:'miss',marker:0,label:'Miss'};
    if (['BULL','DBULL','BULLSEYE','50'].includes(original)) return {kind:'bull',field:'bull',marker:2,label:'Bull'};
    if (['25','SBULL','S25','SINGLEBULL'].includes(original)) return {kind:'bull',field:'bull',marker:1,label:'25'};
    const match=original.match(/^([SDT]?)(20|1[0-9]|[1-9])$/);
    if (!match) return null;
    const multiplier=match[1]||'S';
    const markers={S:1,D:2,T:3}[multiplier]||1;
    return {kind:'number',field:Number(match[2]),multiplier,marker:markers,label:`${multiplier}${match[2]}`};
  }

  function getStep(field,lane=null) {
    if (field==='bull') return 11;
    const goal=state.attackingGoal;
    const routeLane=lane||state.lane;
    const index=ROUTES[goal][routeLane].indexOf(field);
    return index>=0?index:-1;
  }

  function getStepAnyLane(field,goal) {
    if (field==='bull') return 11;
    const upper=ROUTES[goal]?.upper?.indexOf(field)??-1;
    const lower=ROUTES[goal]?.lower?.indexOf(field)??-1;
    return Math.max(upper,lower);
  }

  function laneForField(field,goal=state.attackingGoal) {
    if (field==='bull') return state.lane;
    const upper=ROUTES[goal]?.upper?.indexOf(field)??-1;
    const lower=ROUTES[goal]?.lower?.indexOf(field)??-1;
    if (upper>=0&&lower<0) return 'upper';
    if (lower>=0&&upper<0) return 'lower';
    return state.lane;
  }

  function routeFields(lane=state.lane) {
    const route=ROUTES[state.attackingGoal][lane];
    const index=route.indexOf(state.losField);
    return index>=0?route.slice(index+1):[];
  }

  function markerCountOn(hitMap,field) {
    return Number(hitMap[field]||0);
  }

  function resetRound() {
    state.roundDarts=0;
    state.offenseHits={};
    state.offenseMarkerCount=0;
    state.offenseTarget=null;
    state.offenseTeam=null;
    state.defenseHits={};
    state.defenseMarkerCount=0;
    state.returnHits={};
    state.returnMarkers=0;
    state.fieldGoalKicker=null;
    state.fieldGoalNeeded=0;
    state.fieldGoalMarkers=0;
    state.fieldGoalOriginalAttackingGoal=null;
    state.defenseMarkerCount=0;
  }

  function setBallField(field,position=field==='bull'?'bull':`S${field}`) {
    state.ballField=field;
    state.ballPosition=position;
  }

  function addMarker(hit) {
    const key=hit.kind==='bull'?'bull':String(hit.field);
    state.offenseHits[key]=(state.offenseHits[key]||0)+hit.marker;
    state.offenseMarkerCount+=hit.marker;
    state.offenseTeam=state.activeTeam;
  }

  function evaluateRun() {
    const route=routeFields(state.lane);
    let prefix=[];
    for (const field of route) {
      if (markerCountOn(state.offenseHits,field)>0) prefix.push(field);
      else break;
    }
    if (prefix.length===0) {
      const losMarkers=markerCountOn(state.offenseHits,state.losField);
      if (losMarkers>0) return {valid:true,target:state.losField,markers:losMarkers,losOnly:true,step:state.losStep};
      return {valid:false,target:state.losField,markers:0,step:state.losStep};
    }
    let ownMarkers=0;
    let totalPrefix=0;
    for (const field of prefix) totalPrefix+=markerCountOn(state.offenseHits,field);
    for (const field of prefix) {
      const fieldMarkers=markerCountOn(state.offenseHits,field);
      ownMarkers+=fieldMarkers;
    }
    const target=prefix[prefix.length-1];
    const required=prefix.length;
    const extras=Math.max(0,totalPrefix-required);
    const targetMarkers=markerCountOn(state.offenseHits,target)+extras;
    return {valid:true,target,markers:targetMarkers,step:state.losStep+prefix.length,extras};
  }

  function evaluatePass() {
    if (!markerCountOn(state.offenseHits,state.losField)) return {valid:false,target:state.losField,markers:0,step:state.losStep};
    let target=null;
    let targetStep=-1;
    for (const key of Object.keys(state.offenseHits)) {
      if (key==='bull') {
        if (11>targetStep) { target='bull'; targetStep=11; }
      } else {
        const field=Number(key);
        if (!Number.isInteger(field)) continue;
        const upper=ROUTES[state.attackingGoal].upper.indexOf(field);
        const lower=ROUTES[state.attackingGoal].lower.indexOf(field);
        const step=Math.max(upper,lower);
        if (step>state.losStep&&step>targetStep) { target=field; targetStep=step; }
      }
    }
    if (!target) return {valid:false,target:state.losField,markers:0,step:state.losStep};
    const own=markerCountOn(state.offenseHits,target);
    const losOwn=markerCountOn(state.offenseHits,state.losField);
    const thirdMarkers=state.offenseMarkerCount-losOwn-(target==='bull'?0:own);
    const markers=own+Math.max(0,losOwn-1)+Math.max(0,thirdMarkers);
    return {valid:true,target,markers,step:targetStep};
  }

  function setPassLane(field) {
    if (field==='bull') return;
    state.lane=laneForField(field,state.attackingGoal);
  }

  function processOffenseHit(hit) {
    if (hit.kind==='miss') return;
    addMarker(hit);
  }

  function opponentTeam(team) {
    return team===TEAM.ORANGE?TEAM.BLUE:TEAM.ORANGE;
  }

  function startKickoff(kickoffTeam, returnTeam, receiverAttackingGoal) {
    state.possession=returnTeam;
    state.activeTeam=kickoffTeam;
    state.attackingGoal=receiverAttackingGoal;
    state.lane='upper';
    state.losField=null;
    state.losStep=0;
    state.down=1;
    state.yardsToGo=10;
    state.kickoffStage='kick';
    state.kickoffMarkers=0;
    state.kickoffTarget=null;
    state.kickoffLastField=null;
    state.kickoffTeam=kickoffTeam;
    state.returnTeam=returnTeam;
    state.offenseHits={};
    state.offenseMarkerCount=0;
    state.offenseTarget=null;
    state.offenseTeam=kickoffTeam;
    state.defenseHits={};
    state.defenseMarkerCount=0;
    state.bigPlayTarget=null;
    state.bigPlayMarkers=0;
    state.bigPlayAttacker=null;
    state.bigPlayAttackerHits={};
    state.bigPlayThrower=null;
    state.bigPlayOriginalOffense=null;
    state.bigPlayOriginalDefense=null;
    state.bigPlayOriginalAttackingGoal=null;
    state.bigPlayOriginalDown=1;
    state.bigPlayAllowPass=false;
    state.roundDarts=0;
    state.phase='kickoff';
    state.mode='kickoff';
    setBallField(null,'none');
    syncClock();
  }

  function startBigPlay(target, benchmarkMarkers, benchmarkTeam, responderTeam, options={}) {
    state.bigPlayTarget=target==='bull'?'bull':Number(target);
    state.bigPlayMarkers=benchmarkMarkers;
    state.bigPlayAttacker=benchmarkTeam;
    state.bigPlayAttackerHits=options.attackerHits?{...options.attackerHits}:{};
    state.bigPlayThrower=responderTeam;
    state.bigPlayOriginalOffense=options.originalOffense||benchmarkTeam;
    state.bigPlayOriginalDefense=options.originalDefense||responderTeam;
    state.bigPlayOriginalAttackingGoal=options.originalAttackingGoal||state.attackingGoal;
    state.bigPlayOriginalDown=options.originalDown??state.down;
    state.bigPlayAllowPass=!!options.allowPass;
    state.phase='bigplay';
    state.activeTeam=responderTeam;
    state.possession=benchmarkTeam;
    state.roundDarts=0;
    state.defenseHits={};
    state.defenseMarkerCount=0;
    state.offenseTeam=benchmarkTeam;
    addHistory(`Big-Play-Duell auf ${fieldName(target)} beginnt: ${teamName(benchmarkTeam)} hat ${benchmarkMarkers} Marker, ${teamName(responderTeam)} muss überbieten.`, 'bigplay', responderTeam);
  }

  function finishBigPlayResolution(winner) {
    if (state.extraPointBigPlay) {
      finishExtraPointBigPlayResolution(winner);
      return;
    }
    const target=state.bigPlayTarget;
    const originalOffense=state.bigPlayOriginalOffense;
    const originalAttackingGoal=state.bigPlayOriginalAttackingGoal;
    const allowPass=state.bigPlayAllowPass;

    if (target==='bull') {
      const scoringEndZone=originalAttackingGoal;
      const receiver=opponentTeam(winner);
      const receiverAttackingGoal=scoringEndZone===11?6:11;
      state.scores[winner]+=6;
      addHistory(`${teamName(winner)} erzielt einen Touchdown im Big-Play-Duell auf dem Bullseye: 6 Punkte.`, 'score', winner);
      startKickoff(winner, receiver, receiverAttackingGoal);
      return;
    }

    const winningIsOriginalOffense=winner===originalOffense;
    const newAttackingGoal=winningIsOriginalOffense?originalAttackingGoal:(originalAttackingGoal===11?6:11);
    state.attackingGoal=newAttackingGoal;
    state.losField=target;
    state.lane=laneForField(target,newAttackingGoal);
    state.losStep=getStep(target);
    state.possession=winner;
    state.activeTeam=winner;
    state.down=winningIsOriginalOffense?state.bigPlayOriginalDown:1;
    state.yardsToGo=10;
    state.phase='continuation';
    state.mode='run';
    state.continuationAllowed=true;
    state.continuationRunOnly=!(winningIsOriginalOffense&&allowPass);
    resetRound();
    state.bigPlayTarget=null;
    state.bigPlayMarkers=0;
    state.bigPlayAttacker=null;
    state.bigPlayAttackerHits={};
    state.bigPlayThrower=null;
    state.bigPlayOriginalOffense=null;
    state.bigPlayOriginalDefense=null;
    state.bigPlayOriginalAttackingGoal=null;
    state.bigPlayOriginalDown=1;
    state.bigPlayAllowPass=false;
    setBallField(target,target==='bull'?'bull':`S${target}`);
    addHistory(`${teamName(winner)} gewinnt das Big Play auf ${fieldName(target)} und erhält den Ball für eine Fortsetzung.`, 'bigplay', winner);
  }

  function finishOffenseRound() {
    const runResult=evaluateRun();
    const passResult=evaluatePass();
    let result;
    let playType='run';

    if (passResult.valid&&( !runResult.valid || passResult.step>runResult.step ||
      (passResult.step===runResult.step&&passResult.markers>runResult.markers))) {
      result=passResult;
      playType='pass';
    } else {
      result=runResult;
    }

    state.mode=playType;
    state.originalOffenseType=playType;
    state.offenseTarget=result.target;
    state.offenseMarkerCount=result.markers;
    if (!result.valid) {
      addHistory('Ungültiges Trefferbild. Die Defense wirft auf die Line of Scrimmage.', 'loss', state.activeTeam);
      setBallField(state.losField,`S${state.losField}`);
      stopClock();
    } else {
      setBallField(result.target,result.target==='bull'?'bull':`S${result.target}`);
      if (result.target!=='bull') setPassLane(result.target);
      addHistory(`${playType==='pass'?'Pass':'Lauf'} automatisch erkannt: erreicht ${fieldName(result.target)} mit ${result.markers} Markern.`, 'play', state.activeTeam);
    }
    if (result.valid && result.markers>=5) {
      startBigPlay(result.target, result.markers, state.activeTeam, opponentTeam(state.activeTeam), {
        attackerHits:{...state.offenseHits},
        originalOffense:state.activeTeam,
        originalDefense:opponentTeam(state.activeTeam),
        originalAttackingGoal:state.attackingGoal,
        originalDown:state.down,
        allowPass:false
      });
      return;
    }
    state.phase='defense';
    state.roundDarts=0;
  }

  function processDefenseHit(hit) {
    if (hit.kind==='miss') return;
    if (hit.field===state.ballField|| (hit.kind==='bull'&&state.ballField==='bull')) {
      const key=hit.kind==='bull'?'bull':String(hit.field);
      state.defenseHits[key]=(state.defenseHits[key]||0)+hit.marker;
      state.defenseMarkerCount+=hit.marker;
    }
  }

  function finishDefenseRound() {
    const target=state.ballField;
    const offenseMarkers=state.offenseMarkerCount;
    const defenseTeam=opponentTeam(state.activeTeam);
    const originalValid=state.offenseTarget!=null&&state.offenseMarkerCount>0;

    if (state.defenseMarkerCount===0) {
      state.continuationAllowed=true;
      state.continuationRunOnly=originalValid||state.originalOffenseType==='run';
      state.phase='continuation';
      state.mode='run';
      resetRound();
      addHistory(`Die Defense setzt keinen Marker auf ${fieldName(target)}. 3-Dart-Fortsetzung beginnt auf ${fieldName(target)}.`, 'continuation', state.activeTeam);
      setBallField(target,target==='bull'?'bull':`S${target}`);
      return;
    }

    if (offenseMarkers<5&&state.defenseMarkerCount>=5) {
      startBigPlay(target, state.defenseMarkerCount, defenseTeam, state.activeTeam, {
        attackerHits:{...state.defenseHits},
        originalOffense:state.activeTeam,
        originalDefense:defenseTeam,
        originalAttackingGoal:state.attackingGoal,
        originalDown:state.down,
        allowPass:!originalValid
      });
      return;
    }

    if (state.defenseMarkerCount>=offenseMarkers) {
      consumeDown(`Die Defense gleicht mit ${state.defenseMarkerCount} Markern aus. Kein Raumgewinn.`);
      return;
    }

    applyGain(state.offenseTarget,offenseMarkers);
  }

  function processBigPlayHit(hit) {
    if (hit.kind==='miss') return;
    if (hit.field===state.bigPlayTarget||(hit.kind==='bull'&&state.bigPlayTarget==='bull')) {
      const key=hit.kind==='bull'?'bull':String(hit.field);
      state.defenseHits[key]=(state.defenseHits[key]||0)+hit.marker;
      state.defenseMarkerCount+=hit.marker;
    }
  }

  function finishBigPlayRound() {
    const thrower=state.bigPlayThrower||state.activeTeam;
    const other=opponentTeam(thrower);
    const markers=state.defenseMarkerCount;
    if (markers<state.bigPlayMarkers) {
      finishBigPlayResolution(other);
    } else {
      state.bigPlayAttacker=thrower;
      state.bigPlayAttackerHits={...state.defenseHits};
      state.bigPlayMarkers=markers;
      state.bigPlayThrower=other;
      state.activeTeam=other;
      state.possession=thrower;
      state.defenseHits={};
      state.defenseMarkerCount=0;
      state.roundDarts=0;
      addHistory(`${teamName(thrower)} setzt im Big-Play-Duell auf ${fieldName(state.bigPlayTarget)} neue Marke mit ${markers} Markern. ${teamName(other)} muss überbieten.`, 'bigplay', thrower);
    }
  }

  function resetDownForNewPossession(field) {
    state.losField=field;
    state.losStep=getStep(field);
    state.down=1;
    state.yardsToGo=10;
    setBallField(field,field==='bull'?'bull':`S${field}`);
  }

  function fieldGoalNeeded() {
    const fieldsToEndzone=11-state.losStep;
    if (fieldsToEndzone<=2) return 1;
    if (fieldsToEndzone<=4) return 2;
    if (fieldsToEndzone<=6) return 3;
    return 99;
  }

  function consumeDown(message) {
    stopClock();
    addHistory(message,'down',state.activeTeam);
    if (state.down>=4) {
      const needed=fieldGoalNeeded();
      if (needed<99) {
        const wantsFieldGoal=window.confirm('Field Goal versuchen?\n\n„Abbrechen“ öffnet die Frage für einen Punt.');
        if (wantsFieldGoal) {
          resetRound();
          state.phase='fieldgoal';
          state.mode='fieldgoal';
          state.offenseMarkerCount=0;
          state.fieldGoalKicker=state.activeTeam;
          state.fieldGoalNeeded=needed;
          state.fieldGoalMarkers=0;
          state.fieldGoalOriginalAttackingGoal=state.attackingGoal;
          addHistory(`${teamName(state.activeTeam)} entscheidet sich für ein Field Goal (${needed} Marker auf der 20 nötig).`, 'mode', state.activeTeam);
          return;
        }
      }

      const wantsPunt=window.confirm('Punt ausführen?\n\n„Abbrechen“ führt zum Turn-Over an der aktuellen Line of Scrimmage.');
      if (wantsPunt) {
        resetRound();
        state.phase='kickoff';
        state.mode='kickoff';
        addHistory(`${teamName(state.activeTeam)} puntet.`, 'mode', state.activeTeam);
        return;
      }

      const defense=state.activeTeam===TEAM.ORANGE?TEAM.BLUE:TEAM.ORANGE;
      state.possession=defense;
      state.activeTeam=defense;
      state.down=1;
      state.yardsToGo=10;
      addHistory(`Turn-Over: ${teamName(defense)} übernimmt den Ball auf ${fieldName(state.losField)}.`, 'turnover', defense);
    } else {
      state.down++;
      state.yardsToGo=10;
    }
    resetRound();
    state.phase='regular';
    state.mode='run';
  }

  function applyGain(target,markers) {
    const step=target==='bull'?11:getStep(target);
    if (step>state.losStep) {
      const gain=step-state.losStep;
      state.losField=target;
      state.losStep=step;
      if (target==='bull') {
        state.scores[state.activeTeam]+=6;
        addHistory(`Touchdown für ${teamName(state.activeTeam)}: 6 Punkte.`, 'score', state.activeTeam);
        stopClock();
        state.possession=null;
        state.phase='extra';
        state.extraPointScoringTeam=state.activeTeam;
        state.extraPointOriginalAttackingGoal=state.attackingGoal;
        state.extraPointBigPlay=false;
        state.extraPointContinuation=false;
        state.extraPointWinner=null;
        state.extraPointOffenseResult=null;
        const wantsTwoPoint=window.confirm('Two-Point Conversion versuchen?\n\n„Abbrechen“ startet den PAT.');
        state.phase=wantsTwoPoint?'2pc':'pat';
        state.mode='pass';
        state.extraPointPoints=wantsTwoPoint?2:1;
        state.extraPointIsTwoPoint=wantsTwoPoint;
        resetRound();
        state.losField=state.attackingGoal===11?11:6;
        state.losStep=10;
        addHistory(wantsTwoPoint?'Die Offense versucht eine Two-Point Conversion.':'Die Offense versucht den PAT.', 'mode', state.activeTeam);
        render();
        return;
      }
      state.yardsToGo=Math.max(0,10-gain*10);
      state.down=1;
      state.yardsToGo=10;
      addHistory(`${teamName(state.activeTeam)} erzielt Raumgewinn bis ${fieldName(target)} und bekommt ein neues First Down.`, 'gain', state.activeTeam);
    } else {
      consumeDown('Kein Raumgewinn. Das Down wird verbraucht.');
      return;
    }
    resetRound();
    state.phase='regular';
    state.mode='run';
  }

  function finishContinuation() {
    const runResult=evaluateRun();
    const passResult=evaluatePass();
    let result=runResult;
    let playType='run';

    if (!state.continuationRunOnly&&passResult.valid&&(!runResult.valid||passResult.step>runResult.step||
      (passResult.step===runResult.step&&passResult.markers>runResult.markers))) {
      result=passResult;
      playType='pass';
    }

    if (!result.valid) {
      consumeDown('Die Fortsetzung erzielt keinen gültigen Raumgewinn.');
      return;
    }
    state.mode=playType;
    applyGain(result.target,result.markers);
  }

  function processThrow(raw,eventMeta={}) {
    if (archived||state.timeout||['quarter-end','finished'].includes(state.status)) return false;
    const hit=parseHit(raw);
    if (!hit) return false;
    snapshot();
    const manual=eventMeta.source!=='scolia_ws';
    syncClock();
    const done=()=>{ syncClock(); render(); return true; };

    if (state.phase==='coin'||state.phase==='kickoff') {
      if (hit.kind!=='miss') {
        const key=hit.kind==='bull'?'bull':String(hit.field);
        state.offenseHits[key]=(state.offenseHits[key]||0)+hit.marker;
        state.offenseTeam=state.activeTeam;
        state.kickoffLastField=key;
      }
      state.roundDarts++;
      if (state.roundDarts>=3) finishKickoffKick();
      return done();
    }

    if (state.phase==='kickoffReturn') {
      if (hit.kind!=='miss') {
        const key=hit.kind==='bull'?'bull':String(hit.field);
        state.returnHits[key]=(state.returnHits[key]||0)+hit.marker;
        const fieldNum=key==='bull'?'bull':Number(key);
        if (fieldNum===state.kickoffTarget) {
          state.returnMarkers+=hit.marker;
        }
      }
      state.roundDarts++;
      if (state.roundDarts>=3) finishKickoffReturn();
      return done();
    }

    if (state.phase==='kickoffSpecial') {
      if (hit.kind!=='miss') {
        const key=hit.kind==='bull'?'bull':String(hit.field);
        const fieldNum=key==='bull'?'bull':Number(key);
        if (fieldNum===state.losField || (hit.kind==='bull'&&state.losField==='bull')) {
          state.offenseHits[key]=(state.offenseHits[key]||0)+hit.marker;
        }
      }
      state.roundDarts++;
      if (state.roundDarts>=3) finishKickoffSpecial();
      return done();
    }

    if (state.phase==='regular'||state.phase==='continuation') {
      if (state.phase==='continuation') {
        if (hit.kind!=='miss') addMarker(hit);
        state.roundDarts++;
        if (state.roundDarts>=3) finishContinuation();
        return done();
      }
      if (state.phase==='regular') {
        processOffenseHit(hit);
        state.roundDarts++;
        if (state.roundDarts>=3) finishOffenseRound();
        return done();
      }
    }

    if (state.phase==='defense') {
      processDefenseHit(hit);
      state.roundDarts++;
      if (state.roundDarts>=3) finishDefenseRound();
      return done();
    }

    if (state.phase==='bigplay') {
      processBigPlayHit(hit);
      state.roundDarts++;
      if (state.roundDarts>=3) finishBigPlayRound();
      return done();
    }

    if (state.phase==='fieldgoal') {
      if (hit.field===20) {
        state.offenseHits['20']=(state.offenseHits['20']||0)+hit.marker;
        state.offenseMarkerCount+=hit.marker;
      }
      state.roundDarts++;
      if (state.roundDarts>=3) finishFieldGoal();
      return done();
    }

    if (state.phase==='fieldgoalDefense') {
      if (hit.kind!=='miss') {
        const key=hit.kind==='bull'?'bull':String(hit.field);
        if (key===String(state.losField) || (hit.kind==='bull'&&state.losField==='bull')) {
          state.defenseHits[key]=(state.defenseHits[key]||0)+hit.marker;
          state.defenseMarkerCount+=hit.marker;
        }
      }
      state.roundDarts++;
      if (state.roundDarts>=3) finishFieldGoalDefense();
      return done();
    }

    if (state.phase==='patDefense'||state.phase==='2pcDefense') {
      if (hit.kind!=='miss') {
        const key=hit.kind==='bull'?'bull':String(hit.field);
        if (key===String(state.losField)) {
          state.defenseHits[key]=(state.defenseHits[key]||0)+hit.marker;
          state.defenseMarkerCount+=hit.marker;
        }
      }
      state.roundDarts++;
      if (state.roundDarts>=3) finishExtraPointDefense();
      return done();
    }

    if (state.phase==='extraContinuation') {
      if (hit.kind!=='miss') addMarker(hit);
      state.roundDarts++;
      if (state.roundDarts>=3) finishExtraPointContinuation();
      return done();
    }

    if (state.phase==='pat'||state.phase==='2pc') {
      processOffenseHit(hit);
      state.roundDarts++;
      if (state.roundDarts>=3) {
        if (state.phase==='2pc') evaluatePass();
        finishExtraPoint();
      }
      return done();
    }

    return done();
  }

  function finishKickoffKick() {
    let target=null;
    let max=-1;
    // Das Kickoff-Feld wird von der eigenen Goal-Line des kickenden Teams aus bewertet.
    // state.attackingGoal ist das Ziel des receiving Teams; die Route beginnt hier an der
    // eigenen Goal-Line des kickenden Teams und endet an der gegnerischen Goal-Line.
    for (const key of Object.keys(state.offenseHits)) {
      const markers=Number(state.offenseHits[key]||0);
      if (markers>max) { max=markers; target=key; }
      else if (markers===max && target!==null) {
        const field=key==='bull'?'bull':Number(key);
        const step=field==='bull'?11:getStepAnyLane(field,state.attackingGoal);
        const targetField=target==='bull'?'bull':Number(target);
        const targetStep=targetField==='bull'?11:getStepAnyLane(targetField,state.attackingGoal);
        if (step>targetStep || (step===targetStep && state.kickoffLastField===key)) {
          target=key;
        }
      }
    }

    state.kickoffTarget = target === 'bull' ? 'bull' : Number(target);
    state.kickoffMarkers = Math.max(0,max);
    if (target!==null) state.lane=laneForField(target,state.attackingGoal);

    // Kickoff-Marker für die Return-Offense sichtbar halten
    state.kickoffHits = { ...state.offenseHits };
    state.kickoffTeam = state.offenseTeam;

    const kickoffDetails = Object.entries(state.offenseHits)
      .filter(([,count]) => count > 0)
      .map(([field, count]) => `${count} Marker auf ${fieldName(field)}`)
      .join(', ');

    if (target==='bull') {
      // Touchback: kein Return, keine Special-Teams-Darts
      const returnTeam=state.returnTeam;
      const field=state.attackingGoal===11?4:9;
      setBallField(field,`S${field}`);
      state.losField=field;
      state.losStep=getStep(field);
      state.possession=returnTeam;
      state.activeTeam=returnTeam;
      state.down=1;
      resetRound();
      state.kickoffHits = {};
      state.kickoffTeam = null;
      state.phase='regular';
      state.mode='run';
      state.kickoffStage='done';
      addHistory(`Touchback (${kickoffDetails || 'keine Treffer'}). ${teamName(returnTeam)} beginnt auf ${fieldName(field)}.`, 'kickoff', returnTeam);
    } else if (target!==null) {
      const field=target==='bull'?'bull':Number(target);
      const key=field==='bull'?'bull':String(field);

      // Direktes Big Play beim Kick (>=5 Marker auf dem Landefeld) → Duell startet sofort
      if (state.kickoffMarkers>=5 && target!=='bull') {
        startBigPlay(target, state.kickoffMarkers, state.kickoffTeam, state.returnTeam, {
          attackerHits:{...state.kickoffHits},
          originalOffense:state.returnTeam,
          originalDefense:state.kickoffTeam,
          originalAttackingGoal:state.attackingGoal,
          originalDown:1,
          allowPass:false
        });
        addHistory(`Kickoff landet auf ${fieldName(target)} mit ${state.kickoffMarkers} Markern – Big Play! ${teamName(state.returnTeam)} muss im Big-Play-Duell überbieten. (Kick: ${kickoffDetails || 'keine Treffer'}).`, 'kickoff', state.returnTeam);
      } else {
        setBallField(target,`S${target}`);
        state.losField=target;
        state.losStep=getStep(target);
        state.possession=state.returnTeam;
        state.activeTeam=state.returnTeam;
        state.down=1;
        resetRound();
        state.phase='kickoffReturn';
        state.kickoffStage='return';
        state.returnHits={};
        state.returnMarkers=0;
        addHistory(`Kickoff landet auf ${fieldName(target)} (${kickoffDetails || 'keine Treffer'}). ${teamName(state.returnTeam)} wirft den Return.`, 'kickoff', state.returnTeam);
      }
    } else {
      // Keine Treffer: Touchback-Regel als Fallback
      const returnTeam=state.returnTeam;
      const field=state.attackingGoal===11?4:9;
      setBallField(field,`S${field}`);
      state.losField=field;
      state.losStep=getStep(field);
      state.possession=returnTeam;
      state.activeTeam=returnTeam;
      state.down=1;
      resetRound();
      state.kickoffHits = {};
      state.kickoffTeam = null;
      state.phase='regular';
      state.mode='run';
      state.kickoffStage='done';
      addHistory(`Kein Kickoff-Treffer. ${teamName(returnTeam)} beginnt auf ${fieldName(field)}.`, 'kickoff', returnTeam);
    }
  }

  function finishKickoffReturn() {
    const returnTeam=state.returnTeam;
    const kickTeam=returnTeam===TEAM.ORANGE?TEAM.BLUE:TEAM.ORANGE;
    const target=state.kickoffTarget;

    setBallField(target,`S${target}`);
    state.losField=target;
    state.losStep=getStep(target);
    state.possession=returnTeam;
    state.activeTeam=returnTeam;
    state.down=1;
    state.yardsToGo=10;

    const returnSucceeded = state.returnMarkers >= state.kickoffMarkers;

    const kickoffDetails = Object.entries(state.kickoffHits)
      .filter(([,count]) => count > 0)
      .map(([field, count]) => `${count} Marker auf ${fieldName(field)}`)
      .join(', ');
    const returnDetails = Object.entries(state.returnHits)
      .filter(([,count]) => count > 0)
      .map(([field, count]) => `${count} Marker auf ${fieldName(field)}`)
      .join(', ');

    // Prüfe auf Big Play beim Return (>=5 Marker auf dem Landefeld)
    const returnMarkersOnTarget = Number(state.returnHits[target==='bull'?'bull':String(target)]||0);
    if (returnMarkersOnTarget>=5 && target!=='bull') {
      startBigPlay(target, returnMarkersOnTarget, state.returnTeam, kickTeam, {
        attackerHits:{...state.returnHits},
        originalOffense: state.returnTeam,
        originalDefense: kickTeam,
        originalAttackingGoal: state.attackingGoal,
        originalDown: 1,
        allowPass: false
      });
      addHistory(`Return-Team erzielt ${returnMarkersOnTarget} Marker auf ${fieldName(target)} – Big Play! ${teamName(kickTeam)} muss im Big-Play-Duell überbieten. (Kick: ${kickoffDetails || 'keine Treffer'}, Return: ${returnDetails || 'keine Treffer'}).`, 'bigplay', returnTeam);
      return;
    }

    if (returnSucceeded && target!=='bull') {
      // Prüfe auf Return-Yards: benachbartes Feld mit höherer Schrittzahl (Laufspielzug-Regel)
      const targetStep=getStep(target);
      let returnField=null;
      let returnStep=-1;

      for (const key of Object.keys(state.returnHits)) {
        if (key==='bull') continue;
        const field=Number(key);
        const fieldStep=getStep(field);
        if (fieldStep===targetStep+1 && fieldStep>returnStep) {
          returnField=field;
          returnStep=fieldStep;
        }
      }

      if (returnField!==null) {
        const gain=returnStep-targetStep;
        state.losField=returnField;
        state.losStep=returnStep;
        state.mode='run';
        state.phase='kickoffSpecial';
        resetRound();
        addHistory(`${teamName(returnTeam)} fängt den Kickoff und läuft bis ${fieldName(returnField)} (+${gain*10} Yards) (Kick: ${kickoffDetails || 'keine Treffer'}, Return: ${returnDetails || 'keine Treffer'}). Neues First Down.`, 'kickoff', returnTeam);
        return;
      }
    }

    // Kein Return-Yards: Ballbesitz auf dem Landefeld ohne Raumgewinn → Special Teams
    state.kickoffStage='special';
    state.phase='kickoffSpecial';
    state.roundDarts=0;
    if (returnSucceeded) {
      addHistory(`${teamName(returnTeam)} fängt den Kickoff auf ${fieldName(target)} (Kick: ${kickoffDetails || 'keine Treffer'}, Return: ${returnDetails || 'keine Treffer'}). Kein Raumgewinn.`, 'kickoff', returnTeam);
    } else {
      addHistory(`${teamName(returnTeam)} verfehlt den Fang auf ${fieldName(target)} (Kick: ${kickoffDetails || 'keine Treffer'}, Return: ${returnDetails || 'keine Treffer'}). Ball ohne Return-Yards.`, 'kickoff', returnTeam);
    }
  }

  function finishKickoffSpecial() {
    const returnTeam=state.returnTeam;
    const kickTeam=returnTeam===TEAM.ORANGE?TEAM.BLUE:TEAM.ORANGE;
    const target=state.losField;
    const key=target==='bull'?'bull':String(target);
    const markers=Number(state.offenseHits[key]||0);

    const specialDetails = Object.entries(state.offenseHits)
      .filter(([,count]) => count > 0)
      .map(([field, count]) => `${count} Marker auf ${fieldName(field)}`)
      .join(', ');

    // Prüfe auf Big Play bei Special Teams (>=5 Marker auf dem Landefeld)
    if (markers>=5) {
      startBigPlay(target, markers, kickTeam, returnTeam, {
        attackerHits:{...state.offenseHits},
        originalOffense:returnTeam,
        originalDefense:kickTeam,
        originalAttackingGoal:state.attackingGoal,
        originalDown:1,
        allowPass:false
      });
      addHistory(`Special Teams erzielt ${markers} Marker auf ${fieldName(target)} – Big Play! ${teamName(returnTeam)} muss im Big-Play-Duell überbieten. (Special: ${specialDetails}).`, 'bigplay', kickTeam);
      return;
    }

    state.possession=returnTeam;
    state.activeTeam=returnTeam;
    state.losField=target;
    state.lane=laneForField(target,state.attackingGoal);
    state.losStep=getStep(target);
    resetRound();
    state.kickoffHits = {};
    state.kickoffTeam = null;
    state.bigPlayTarget = null;
    state.bigPlayMarkers = 0;
    state.bigPlayAttacker = null;
    state.bigPlayAttackerHits = {};
    state.bigPlayThrower = null;
    state.bigPlayOriginalOffense = null;
    state.bigPlayOriginalDefense = null;
    state.bigPlayOriginalAttackingGoal = null;
    state.bigPlayOriginalDown = 1;
    state.bigPlayAllowPass = false;
    state.phase='regular';
    state.mode='run';
    state.kickoffStage='done';
  }

  function finishFieldGoal() {
    const kicker=state.fieldGoalKicker||state.activeTeam;
    const target=state.losField;
    const markers=Number(state.offenseHits['20']||0);
    const needed=state.fieldGoalNeeded||fieldGoalNeeded();
    state.fieldGoalKicker=kicker;
    state.fieldGoalNeeded=needed;
    state.fieldGoalMarkers=markers;

    if (markers<needed) {
      const defense=opponentTeam(kicker);
      state.attackingGoal=state.attackingGoal===11?6:11;
      state.losField=target;
      state.lane=laneForField(target,state.attackingGoal);
      state.losStep=getStep(target);
      state.possession=defense;
      state.activeTeam=defense;
      state.down=1;
      state.yardsToGo=10;
      resetRound();
      state.phase='regular';
      state.mode='run';
      addHistory(`Field Goal verfehlt die nötige Marke von ${needed}. Turn-Over an der Line of Scrimmage.`, 'turnover', defense);
      return;
    }

    // Der Kick reicht mindestens so weit wie nötig; die Defense antwortet auf der Line of Scrimmage.
    state.phase='fieldgoalDefense';
    state.roundDarts=0;
    state.defenseHits={};
    state.defenseMarkerCount=0;
    state.activeTeam=opponentTeam(kicker);
    addHistory(`${teamName(kicker)} erzielt ${markers} Marker auf der 20 (${needed} nötig). Die Defense warft auf die Line of Scrimmage.`, 'fieldgoal', kicker);
  }

  function finishFieldGoalDefense() {
    const kicker=state.fieldGoalKicker;
    const defense=opponentTeam(kicker);
    const target=state.losField;
    const dm=state.defenseMarkerCount;
    const fgMarkers=state.fieldGoalMarkers;
    const originalAttackingGoal=state.fieldGoalOriginalAttackingGoal||state.attackingGoal;

    if ((fgMarkers>=5&&dm>=fgMarkers) || (fgMarkers<5&&dm>=5)) {
      const benchmark=Math.max(fgMarkers,dm);
      startBigPlay(target, benchmark, defense, kicker, {
        attackerHits:{...state.defenseHits},
        originalOffense:kicker,
        originalDefense:defense,
        originalAttackingGoal:originalAttackingGoal,
        originalDown:1,
        allowPass:false
      });
      addHistory(`Field Goal wird durch Big Play blockiert: ${teamName(defense)} hat ${dm} Marker auf der Line of Scrimmage. ${teamName(kicker)} muss überbieten.`, 'bigplay', defense);
      return;
    }

    state.scores[kicker]+=3;
    addHistory(`Field Goal erfolgreich: 3 Punkte für ${teamName(kicker)}.`, 'score', kicker);
    const receivingTeam=defense;
    const receiverAttackingGoal=originalAttackingGoal===11?6:11;
    startKickoff(kicker, receivingTeam, receiverAttackingGoal);
  }

  function evaluateExtraPointAttempt() {
    const losMarkers=markerCountOn(state.offenseHits,state.losField);
    const bullMarkers=markerCountOn(state.offenseHits,'bull');
    if (bullMarkers>0) {
      const losOwn=markerCountOn(state.offenseHits,state.losField);
      const third=state.offenseMarkerCount-losOwn-bullMarkers;
      return {valid:true,target:'bull',markers:bullMarkers+Math.max(0,losOwn-1)+Math.max(0,third),step:11};
    }
    if (losMarkers>=5) return {valid:true,target:state.losField,markers:losMarkers,step:state.losStep};
    return evaluatePass();
  }

  function finishExtraPoint() {
    const scoringTeam=state.extraPointScoringTeam||state.activeTeam;
    const originalGoal=state.extraPointOriginalAttackingGoal||state.attackingGoal;
    const points=state.extraPointPoints||(state.phase==='2pc'?2:1);
    state.extraPointIsTwoPoint=state.phase==='2pc';
    const result=evaluateExtraPointAttempt();
    state.extraPointOffenseResult=result;

    if (result.valid && result.target==='bull') {
      state.scores[scoringTeam]+=points;
      addHistory(`${teamName(scoringTeam)} erzielt ${points} Punkt${points===1?'':'e'} durch ${state.extraPointIsTwoPoint?'Two-Point Conversion':'PAT'}.`, 'score', scoringTeam);
      startKickoff(scoringTeam, opponentTeam(scoringTeam), originalGoal===11?6:11);
      return;
    }

    if (result.valid && result.markers>=5) {
      startBigPlay(result.target, result.markers, scoringTeam, opponentTeam(scoringTeam), {
        attackerHits:{...state.offenseHits},
        originalOffense:scoringTeam,
        originalDefense:opponentTeam(scoringTeam),
        originalAttackingGoal:originalGoal,
        originalDown:1,
        allowPass:state.phase==='2pc'
      });
      state.extraPointBigPlay=true;
      state.extraPointScoringTeam=scoringTeam;
      state.extraPointOriginalAttackingGoal=originalGoal;
      state.extraPointPoints=points;
      return;
    }

    resetDefenseOnly();
    state.phase=state.phase==='2pc'?'2pcDefense':'patDefense';
    state.mode=state.phase;
    state.activeTeam=opponentTeam(scoringTeam);
    state.possession=opponentTeam(scoringTeam);
    state.defenseHits={};
    state.defenseMarkerCount=0;
    state.roundDarts=0;
    addHistory(`${teamName(opponentTeam(scoringTeam))} warft auf die Line of Scrimmage, um den ${state.phase==='2pcDefense'?'2PC':'PAT'} zu blockieren.`, 'event', opponentTeam(scoringTeam));
  }

  function resetDefenseOnly() {
    state.defenseHits={};
    state.defenseMarkerCount=0;
    state.roundDarts=0;
  }

  function finishExtraPointDefense() {
    const scoringTeam=state.extraPointScoringTeam||state.activeTeam;
    const defense=opponentTeam(scoringTeam);
    const originalGoal=state.extraPointOriginalAttackingGoal||state.attackingGoal;
    state.extraPointIsTwoPoint=state.phase==='2pcDefense';
    if (state.defenseMarkerCount>=5) {
      startBigPlay(state.losField, state.defenseMarkerCount, defense, scoringTeam, {
        attackerHits:{...state.defenseHits},
        originalOffense:scoringTeam,
        originalDefense:defense,
        originalAttackingGoal:originalGoal,
        originalDown:1,
        allowPass:state.phase==='2pcDefense'
      });
      state.extraPointBigPlay=true;
      state.extraPointScoringTeam=scoringTeam;
      state.extraPointOriginalAttackingGoal=originalGoal;
      state.extraPointPoints=state.phase==='2pcDefense'?2:1;
      addHistory(`${teamName(defense)} löst ein Big Play auf der Line of Scrimmage aus und blockiert den ${state.extraPointIsTwoPoint?'2PC':'PAT'}.`, 'bigplay', defense);
      return;
    }
    startKickoff(scoringTeam, defense, originalGoal===11?6:11);
  }

  function finishExtraPointBigPlayResolution(winner) {
    const target=state.bigPlayTarget;
    const scoringTeam=state.extraPointScoringTeam||state.bigPlayOriginalOffense;
    const originalGoal=state.extraPointOriginalAttackingGoal||state.bigPlayOriginalAttackingGoal;
    if (target==='bull') {
      state.extraPointBigPlay=false;
      state.scores[winner]+=2;
      addHistory(`${teamName(winner)} erzielt 2 Punkte im Big-Play-Duell des ${state.extraPointIsTwoPoint?'Two-Point Conversion':'PAT'}.`, 'score', winner);
      startKickoff(scoringTeam, opponentTeam(scoringTeam), originalGoal===11?6:11);
      return;
    }

    const newGoal=winner===state.bigPlayOriginalOffense?originalGoal:(originalGoal===11?6:11);
    state.extraPointBigPlay=false;
    state.phase='extraContinuation';
    state.mode=(winner===state.bigPlayOriginalOffense && state.bigPlayAllowPass)?'pass':'run';
    state.activeTeam=winner;
    state.possession=winner;
    state.attackingGoal=newGoal;
    state.losField=target;
    state.lane=laneForField(target,newGoal);
    state.losStep=getStep(target);
    state.down=1;
    state.yardsToGo=10;
    state.offenseHits={};
    state.offenseMarkerCount=0;
    state.offenseTarget=null;
    state.offenseTeam=winner;
    state.defenseHits={};
    state.defenseMarkerCount=0;
    state.roundDarts=0;
    state.extraPointContinuation=true;
    state.extraPointWinner=winner;
    state.extraPointScoringTeam=scoringTeam;
    state.extraPointOriginalAttackingGoal=originalGoal;
    state.bigPlayTarget=null;
    state.bigPlayMarkers=0;
    state.bigPlayAttacker=null;
    state.bigPlayAttackerHits={};
    state.bigPlayThrower=null;
    state.bigPlayOriginalOffense=null;
    state.bigPlayOriginalDefense=null;
    state.bigPlayOriginalAttackingGoal=null;
    state.bigPlayOriginalDown=1;
    state.bigPlayAllowPass=false;
    addHistory(`${teamName(winner)} gewinnt das Big Play und versucht 2 Punkte in der Fortsetzung.`, 'bigplay', winner);
  }

  function finishExtraPointContinuation() {
    const winner=state.extraPointWinner||state.activeTeam;
    const result=evaluatePass();
    if (result.valid && result.target==='bull') {
      state.scores[winner]+=2;
      addHistory(`${teamName(winner)} erzielt 2 Punkte in der Fortsetzung.`, 'score', winner);
      const scoringTeam=state.extraPointScoringTeam||state.bigPlayOriginalOffense;
      const originalGoal=state.extraPointOriginalAttackingGoal||state.attackingGoal;
      state.extraPointContinuation=false;
      state.extraPointWinner=null;
      startKickoff(scoringTeam, opponentTeam(scoringTeam), originalGoal===11?6:11);
      return;
    }
    if (result.valid && result.markers>=5) {
      startBigPlay(result.target, result.markers, winner, opponentTeam(winner), {
        attackerHits:{...state.offenseHits},
        originalOffense:winner,
        originalDefense:opponentTeam(winner),
        originalAttackingGoal:state.attackingGoal,
        originalDown:1,
        allowPass:state.mode==='pass'
      });
      state.extraPointBigPlay=true;
      addHistory(`${teamName(winner)} löst ein Big Play in der Fortsetzung aus.`, 'bigplay', opponentTeam(winner));
      return;
    }
    addHistory('Die Fortsetzung erreicht die Endzone nicht.', 'play', winner);
    const scoringTeam=state.extraPointScoringTeam||state.bigPlayOriginalOffense;
    const originalGoal=state.extraPointOriginalAttackingGoal||state.attackingGoal;
    state.extraPointContinuation=false;
    state.extraPointWinner=null;
    startKickoff(scoringTeam, opponentTeam(scoringTeam), originalGoal===11?6:11);
  }

  let coinSelection={winner:null,receiveChoice:null,goalChoice:null};

  function coinFlip() {
    coinSelection={winner:null,receiveChoice:null,goalChoice:null};
    $('coinFlipResult').textContent='Welches Team hat die Münze gewonnen? Anschließend treffen beide Teams ihre Entscheidungen.';
    $('coinReceiveLegend').textContent='Gewinnerteam entscheidet';
    $('coinGoalLegend').textContent='Verliererteam wählt die angegriffene Goal-Line';
    document.querySelectorAll('[data-coin-winner],[data-coin-choice]').forEach(button=>button.classList.remove('selected','selected-team-orange','selected-team-blue'));
    $('confirmCoinFlipBtn').disabled=true;
    $('coinFlipPanel').hidden=false;
  }

  function chooseCoinWinner(winner) {
    coinSelection.winner=winner;
    const loser=winner===TEAM.ORANGE?TEAM.BLUE:TEAM.ORANGE;
    document.querySelectorAll('[data-coin-winner]').forEach(button=>{
      const selected=button.dataset.coinWinner===winner;
      button.classList.toggle('selected',selected);
      button.classList.toggle('selected-team-orange',selected&&winner===TEAM.ORANGE);
      button.classList.toggle('selected-team-blue',selected&&winner===TEAM.BLUE);
    });
    document.querySelectorAll('[data-coin-choice="receive"],[data-coin-choice="kick"]').forEach(button=>{
      const selected=button.classList.contains('selected');
      button.classList.toggle('selected-team-orange',selected&&winner===TEAM.ORANGE);
      button.classList.toggle('selected-team-blue',selected&&winner===TEAM.BLUE);
    });
    document.querySelectorAll('[data-coin-choice="goal11"],[data-coin-choice="goal6"]').forEach(button=>{
      const selected=button.classList.contains('selected');
      button.classList.toggle('selected-team-orange',selected&&loser===TEAM.ORANGE);
      button.classList.toggle('selected-team-blue',selected&&loser===TEAM.BLUE);
    });
    $('coinFlipResult').textContent=`Gewonnen hat ${teamName(winner)}. ${teamName(winner)} entscheidet über Empfang oder Kickoff; ${teamName(loser)} wählt anschließend die angegriffene Goal-Line.`;
    $('coinReceiveLegend').textContent=`${teamName(winner)} entscheidet`;
    $('coinGoalLegend').textContent=`${teamName(loser)} wählt die angegriffene Goal-Line`;
    $('confirmCoinFlipBtn').disabled=true;
  }

  function chooseCoinOption(choice) {
    if(choice==='receive'||choice==='kick') {
      coinSelection.receiveChoice=choice;
      document.querySelectorAll('[data-coin-choice="receive"],[data-coin-choice="kick"]').forEach(button=>{
        const selected=button.dataset.coinChoice===choice;
        button.classList.toggle('selected',selected);
        button.classList.toggle('selected-team-orange',selected&&coinSelection.winner===TEAM.ORANGE);
        button.classList.toggle('selected-team-blue',selected&&coinSelection.winner===TEAM.BLUE);
      });
    }
    if(choice==='goal11'||choice==='goal6') {
      coinSelection.goalChoice=choice==='goal11'?11:6;
      document.querySelectorAll('[data-coin-choice="goal11"],[data-coin-choice="goal6"]').forEach(button=>{
        const selected=button.dataset.coinChoice===choice;
        const loser=coinSelection.winner===TEAM.ORANGE?TEAM.BLUE:TEAM.ORANGE;
        button.classList.toggle('selected',selected);
        button.classList.toggle('selected-team-orange',selected&&loser===TEAM.ORANGE);
        button.classList.toggle('selected-team-blue',selected&&loser===TEAM.BLUE);
      });
    }

    $('confirmCoinFlipBtn').disabled=!(coinSelection.winner&&coinSelection.receiveChoice&&coinSelection.goalChoice);
  }

  function confirmCoinFlip() {
    if(!coinSelection.winner||!coinSelection.receiveChoice||!coinSelection.goalChoice) return;

    const winner=coinSelection.winner;
    const loser=winner===TEAM.ORANGE?TEAM.BLUE:TEAM.ORANGE;
    snapshot();
    const receiver=coinSelection.receiveChoice==='receive'?winner:(winner===TEAM.ORANGE?TEAM.BLUE:TEAM.ORANGE);
    const loserGoal=coinSelection.goalChoice;
    const loserOwnGoal=loserGoal===11?6:11;
    const receiverGoal=loserOwnGoal===11?6:11;
    const kicker=receiver===TEAM.ORANGE?TEAM.BLUE:TEAM.ORANGE;

    state.possession=receiver;
    state.activeTeam=kicker;
    state.attackingGoal=receiverGoal;
    state.lane='upper';
    state.losField=null;
    state.losStep=0;
    state.down=1;
    state.yardsToGo=10;
    state.coinWinner=winner;
    state.coinResolved=true;
    state.kickoffStage='kick';
    state.kickoffMarkers=0;
    state.kickoffTarget=null;
    state.kickoffLastField=null;
    state.returnTeam=receiver;
    resetRound();
    state.status='playing';
    state.phase='kickoff';
    state.mode='kickoff';
    setBallField(null,'none');

    addHistory(`${teamName(winner)} gewinnt den Münzwurf und ${coinSelection.receiveChoice==='receive'?`empfängt den Opening-Kickoff`:`führt den ersten Kickoff aus`}. ${teamName(receiver)} greift die gegnerische Endzone über die ${receiverGoal} an.`, 'coin', winner);
    $('coinFlipPanel').hidden=true;
    coinSelection={receiveChoice:null,goalChoice:null};
    render();
  }


  function toggleTimeout() {
    if (state.status!=='playing') return;
    checkpointClock();
    state.timeout=!state.timeout;
    state.quarterStartedAt=state.timeout?null:new Date().toISOString();
  }

  function adjustTime(seconds) {
    checkpointClock();
    state.timeRemainingMs=Math.max(0,Math.min(15*60*1000,state.timeRemainingMs+seconds*1000));
    render();
  }

  function updateClock() {
    if (state.status!=='playing'||state.timeout) return;
    const ms=remainingMs();
    if (ms<=0) {
      state.timeRemainingMs=0;
      if (state.quarter<4) {
        state.status='quarter-end';
        state.quarterStartedAt=null;
        addHistory(`Quarter ${state.quarter} beendet.`, 'quarter');
      } else {
        state.status='finished';
        state.quarterStartedAt=null;
        addHistory('Spielzeit beendet.', 'finished');
      }
      render();
    } else {
      renderClock();
    }
  }

  function renderClock() {
    const ms=Math.max(0,remainingMs());
    const totalSeconds=Math.ceil(ms/1000);
    const minutes=Math.floor(totalSeconds/60);
    const seconds=totalSeconds%60;
    if ($('clock')) $('clock').textContent=`${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`;
  }

  function possessionText() {
    if (state.phase==='kickoff') return `Kickoff · ${teamName(state.activeTeam)} kickt`;
    if (!state.possession) return state.ballField?`Ball auf ${fieldName(state.ballField)}`:'Kickoff wird vorbereitet';
    return `Ballbesitz ${teamName(state.possession)} auf ${fieldName(state.ballField)} · ${state.down}. Down`;
  }

  const SVG_NS='http://www.w3.org/2000/svg';

  function svgElement(tag,attrs={}) {
    const node=document.createElementNS(SVG_NS,tag);
    Object.entries(attrs).forEach(([name,value])=>node.setAttribute(name,String(value)));
    return node;
  }

  function polarPoint(radius,angleDegrees) {
    const angle=angleDegrees*Math.PI/180;
    return {x:250+radius*Math.sin(angle),y:250-radius*Math.cos(angle)};
  }

  function sectorPath(innerRadius,outerRadius,startAngle,endAngle) {
    const outerStart=polarPoint(outerRadius,startAngle);
    const outerEnd=polarPoint(outerRadius,endAngle);
    const innerEnd=polarPoint(innerRadius,endAngle);
    const innerStart=polarPoint(innerRadius,startAngle);
    return `M ${outerStart.x} ${outerStart.y} A ${outerRadius} ${outerRadius} 0 0 1 ${outerEnd.x} ${outerEnd.y} L ${innerEnd.x} ${innerEnd.y} A ${innerRadius} ${innerRadius} 0 0 0 ${innerStart.x} ${innerStart.y} Z`;
  }

  function getMarkerData() {
    const data={orange:{},blue:{}};
    const add=(team,field,count)=>{
      if(!team||!count) return;
      const key=field==='bull'?'bull':String(field);
      data[team][key]=(data[team][key]||0)+count;
    };
    const offenseTeam=state.offenseTeam||state.activeTeam;
    const defenseTeam=offenseTeam===TEAM.ORANGE?TEAM.BLUE:TEAM.ORANGE;
    const phase=state.phase;

    if (phase==='kickoff') {
      Object.entries(state.offenseHits||{}).forEach(([field,count])=>add(offenseTeam,field,count));
    } else if (phase==='kickoffReturn') {
      const kickField=state.kickoffTarget;
      if (kickField!=null) {
        const count=Number((state.kickoffHits||{})[kickField==='bull'?'bull':String(kickField)]||0);
        add(state.kickoffTeam||defenseTeam,kickField,count);
      }
      Object.entries(state.returnHits||{}).forEach(([field,count])=>add(state.returnTeam||offenseTeam,field,count));
    } else if (phase==='kickoffSpecial') {
      const field=state.losField;
      if (field!=null) {
        const count=Number((state.offenseHits||{})[field==='bull'?'bull':String(field)]||0);
        add(state.kickoffTeam||defenseTeam,field,count);
      }
    } else if (phase==='bigplay') {
      const target=state.bigPlayTarget;
      if (target!=null) {
        add(state.bigPlayAttacker,target,state.bigPlayMarkers);
        add(state.bigPlayThrower,target,state.defenseMarkerCount);
      }
    } else if (phase==='fieldgoalDefense') {
      const kicker=state.fieldGoalKicker;
      const defense=opponentTeam(kicker);
      Object.entries(state.offenseHits||{}).forEach(([field,count])=>add(kicker,field,count));
      Object.entries(state.defenseHits||{}).forEach(([field,count])=>add(defense,field,count));
    } else if (phase==='fieldgoal') {
      Object.entries(state.offenseHits||{}).forEach(([field,count])=>add(offenseTeam,field,count));
    } else if (phase==='patDefense'||phase==='2pcDefense') {
      Object.entries(state.offenseHits||{}).forEach(([field,count])=>add(offenseTeam,field,count));
      Object.entries(state.defenseHits||{}).forEach(([field,count])=>add(defenseTeam,field,count));
    } else if (phase==='extraContinuation') {
      Object.entries(state.offenseHits||{}).forEach(([field,count])=>add(offenseTeam,field,count));
    } else if (phase==='pat'||phase==='2pc') {
      Object.entries(state.offenseHits||{}).forEach(([field,count])=>add(offenseTeam,field,count));
      Object.entries(state.defenseHits||{}).forEach(([field,count])=>add(defenseTeam,field,count));
    }
    return data;
  }

  function buildDartboard() {
    const svg=$('dartboardSvg');
    if (!svg) return;
    svg.replaceChildren();

    const defs=svgElement('defs');
    const boardClip=svgElement('clipPath',{id:'americanBoardCircleClip'});
    boardClip.appendChild(svgElement('circle',{cx:250,cy:250,r:238}));
    defs.appendChild(boardClip);
    [['orangeGoalGlow','#f28c28'],['blueGoalGlow','#2585e8']].forEach(([id,color])=>{
      const gradient=svgElement('radialGradient',{id,cx:'50%',cy:'50%',r:'50%'});
      gradient.appendChild(svgElement('stop',{offset:'0%', 'stop-color':color,'stop-opacity':'.68'}));
      gradient.appendChild(svgElement('stop',{offset:'48%', 'stop-color':color,'stop-opacity':'.32'}));
      gradient.appendChild(svgElement('stop',{offset:'100%', 'stop-color':color,'stop-opacity':'0'}));
      defs.appendChild(gradient);
    });
    svg.appendChild(defs);

    // Visualize markers for each team on the dartboard
    const markerData=getMarkerData();


    const loser=state.coinWinner===TEAM.ORANGE?TEAM.BLUE:(state.coinWinner===TEAM.BLUE?TEAM.ORANGE:null);
    const loserGoal=state.attackingGoal===11?11:6;
    const winnerGoal=loserGoal===11?6:11;
    const orangeGoal=loser===TEAM.ORANGE?loserGoal:winnerGoal;
    const blueGoal=loser===TEAM.BLUE?loserGoal:winnerGoal;
    const floodlights=svgElement('g',{'clip-path':'url(#americanBoardCircleClip)','class':'goal-floodlights'});
    if (state.coinResolved&&loser) {
      [
        {goal:orangeGoal,gradient:'orangeGoalGlow'},
        {goal:blueGoal,gradient:'blueGoalGlow'}
      ].forEach(({goal,gradient})=>{
        const index=DARTBOARD_ORDER.indexOf(goal);
        if(index>=0) {
          const point=polarPoint(252,index*18);
          floodlights.appendChild(svgElement('circle',{cx:point.x,cy:point.y,r:210,class:'goal-floodlight',fill:`url(#${gradient})`,'aria-hidden':'true'}));
        }
      });
    }

    svg.appendChild(svgElement('circle',{cx:250,cy:250,r:238,class:'board-back'}));

    const rings=[
      {inner:196,outer:224,multiplier:'D',label:'Double',classes:['board-red','board-green']},
      {inner:132,outer:196,multiplier:'S',label:'Single',classes:['board-black','board-cream']},
      {inner:96,outer:132,multiplier:'T',label:'Triple',classes:['board-red','board-green']},
      {inner:42,outer:96,multiplier:'s',label:'Single',classes:['board-black','board-cream']}
    ];

    const targetTeamClass=state.activeTeam===TEAM.ORANGE?'team-orange-target':'team-blue-target';
    rings.forEach(ring=>DARTBOARD_ORDER.forEach((field,index)=>{
      const center=index*18;
      const targetHighlight=state.ballField!==null&&Number(state.ballField)===field?` target-highlight ${targetTeamClass}`:'';
      const path=svgElement('path',{d:sectorPath(ring.inner,ring.outer,center-9,center+9),class:`board-wedge ${ring.classes[index%2]}${targetHighlight}`,'data-hit':ring.multiplier+field,'tabindex':'0',role:'button','aria-label':`${ring.label} ${field}`});
      path.appendChild(svgElement('title')).textContent=`${ring.label} ${field}`;
      svg.appendChild(path);
    }));

    svg.appendChild(floodlights);

    const bullTargetHighlight=state.ballField==='bull'?` target-highlight ${targetTeamClass}`:'';
    const outerBull=svgElement('circle',{cx:250,cy:250,r:42,class:`board-outer-bull${bullTargetHighlight}`,'data-hit':'25',tabindex:'0',role:'button','aria-label':'Single Bull 25'});
    outerBull.appendChild(svgElement('title')).textContent='Single Bull · 25';
    svg.appendChild(outerBull);

    const bull=svgElement('circle',{cx:250,cy:250,r:18,class:`board-bull${bullTargetHighlight}`,'data-hit':'Bull',tabindex:'0',role:'button','aria-label':'Bull 50'});
    bull.appendChild(svgElement('title')).textContent='Bull · 50';
    svg.appendChild(bull);

    const undoAction=svgElement('g',{class:`board-board-action board-board-action-undo${undoStack.length?'':' is-disabled'}`,role:'button',tabindex:undoStack.length?'0':'-1','aria-label':'Letzten Dart zurücknehmen','data-board-action':'undo','aria-disabled':String(!undoStack.length)});
    undoAction.appendChild(svgElement('rect',{x:12,y:454,width:112,height:32,rx:16,class:'board-action-face'}));
    undoAction.appendChild(svgElement('text',{x:68,y:470,class:'board-action-label','text-anchor':'middle','dominant-baseline':'central'})).textContent='Rückgängig';
    svg.appendChild(undoAction);

    const missDisabled=state.timeout||['quarter-end','finished'].includes(state.status)||archived;
    const missAction=svgElement('g',{class:`board-board-action board-board-action-miss${missDisabled?' is-disabled':''}`,role:'button',tabindex:missDisabled?'-1':'0','aria-label':'Fehlwurf','data-board-action':'miss','aria-disabled':String(missDisabled)});
    missAction.appendChild(svgElement('rect',{x:376,y:454,width:112,height:32,rx:16,class:'board-action-face'}));
    missAction.appendChild(svgElement('text',{x:432,y:470,class:'board-action-label','text-anchor':'middle','dominant-baseline':'central'})).textContent='Fehlwurf';
    svg.appendChild(missAction);

    let ballX=250,ballY=250;
    if (state.ballPosition==='25') {
      ballX=250; ballY=220;
    } else if (state.ballPosition==='bull') {
      ballX=250; ballY=250;
    } else if (state.ballField!=='bull') {
      const index=DARTBOARD_ORDER.indexOf(Number(state.ballField));
      if (index>=0) {
        const match=String(state.ballPosition).match(/^([sSDT])(?:20|1[0-9]|[1-9])$/);
        const radius=match?({D:210,S:164,T:114,s:69}[match[1]??'S']||164):164;
        const point=polarPoint(radius,index*18);
        ballX=point.x; ballY=point.y;
      }
    }
    const marker=svgElement('text',{x:ballX,y:ballY,class:'ball-marker','text-anchor':'middle','dominant-baseline':'central','aria-label':'American Football auf der Ballposition'});
    marker.textContent='🏈';
    svg.appendChild(marker);

    DARTBOARD_ORDER.forEach((field,index)=>{
      const point=polarPoint(232,index*18);
      // Draw marker numbers for each team if present
      ['orange','blue'].forEach(team => {
        if (markerData[team][field]) {
          svg.appendChild(svgElement('text', {
            x: point.x,
            y: point.y + (team === 'orange' ? -18 : 18),
            class: `board-marker-number marker-${team}`,
            'text-anchor': 'middle',
            'dominant-baseline': 'central',
            'aria-label': `Marker ${markerData[team][field]} für Team ${team.charAt(0).toUpperCase() + team.slice(1)}`
          })).textContent = String(markerData[team][field]);
        }
      });
      const label=svgElement('text',{x:point.x,y:point.y,class:'board-number','text-anchor':'middle','dominant-baseline':'central','aria-hidden':'true'});
      label.textContent=String(field);
      svg.appendChild(label);
    });
  }

  function render() {
    if ($('halfLabel')) $('halfLabel').textContent=`Quarter ${state.quarter}`;
    if ($('orangeScore')) $('orangeScore').textContent=String(state.scores.orange);
    if ($('blueScore')) $('blueScore').textContent=String(state.scores.blue);
    if ($('orangeScorePanel')) $('orangeScorePanel').classList.toggle('team-active',state.activeTeam===TEAM.ORANGE);
    if ($('blueScorePanel')) $('blueScorePanel').classList.toggle('team-active',state.activeTeam===TEAM.BLUE);
    if ($('possessionBanner')) $('possessionBanner').textContent=possessionText();
    if ($('matchStatus')) $('matchStatus').textContent=state.timeout?'TIMEOUT · Uhr angehalten':state.phase==='coin'?'Münzwurf':state.phase==='kickoff'?'Kickoff':state.phase==='defense'?'Defense wirft':state.phase==='bigplay'?'Big-Play-Duell':state.phase==='continuation'?'Fortsetzung':state.phase==='fieldgoal'?'Field Goal':`${state.mode==='pass'?'Pass':'Lauf'}${state.roundDarts?' · Dart '+(state.roundDarts+1):''}`;
    renderClock();
    const ticker=$('eventTicker');
    if (ticker) {
      ticker.replaceChildren();
      if (!state.history.length) { const li=document.createElement('li');li.className='ticker-empty';li.textContent='Der Spielverlauf erscheint hier.';ticker.appendChild(li); }
      else state.history.forEach(entry=>{const li=document.createElement('li');li.textContent=entry.text;ticker.appendChild(li);});
    }
    buildDartboard();
  }

  function undo() {
    if (!undoStack.length) return;
    state=cleanState(JSON.parse(undoStack.pop()));
    render();
  }

  function persistLocal() { try { localStorage.setItem(STORAGE_KEY,JSON.stringify(state)); } catch(_) {} }

  function bind() {
    const svg=$('dartboardSvg');
    svg?.addEventListener('click',event=>{
      const action=event.target.closest('[data-board-action]');
      if(action&&action.getAttribute('aria-disabled')!=='true') {
        if(action.dataset.boardAction==='undo') undo();
        if(action.dataset.boardAction==='miss') processThrow('Miss',{source:'ui'});
        return;
      }
      const field=event.target.closest('[data-hit]');
      if(field&&!field.classList.contains('is-disabled')) processThrow(field.dataset.hit,{source:'ui'});
    });
    svg?.addEventListener('keydown',event=>{
      if(event.key!=='Enter'&&event.key!==' ') return;
      const action=event.target.closest('[data-board-action]');
      if(action&&action.getAttribute('aria-disabled')!=='true') {
        event.preventDefault();
        if(action.dataset.boardAction==='undo') undo();
        if(action.dataset.boardAction==='miss') processThrow('Miss',{source:'ui'});
        return;
      }
      const field=event.target.closest('[data-hit]');
      if(field&&!field.classList.contains('is-disabled')) {
        event.preventDefault();
        processThrow(field.dataset.hit,{source:'ui'});
      }
    });
    $('timeoutBtn')?.addEventListener('click',toggleTimeout);
    document.querySelectorAll('[data-time-adjust]').forEach(button=>button.addEventListener('click',()=>adjustTime(Number(button.dataset.timeAdjust))));
    $('applyTimeAdjustBtn')?.addEventListener('click',()=>adjustTime(Number($('customTimeAdjust').value)||0));
    $('resetBtn')?.addEventListener('click',()=>{
      state=initialState();
      undoStack=[];
      coinSelection={winner:null,receiveChoice:null,goalChoice:null};
      if($('coinFlipPanel')) $('coinFlipPanel').hidden=true;
      addHistory('Neues Spiel bereit. Münzwurf erforderlich.','period');
      render();
    });
    $('coinFlipBtn')?.addEventListener('click',coinFlip);
    document.querySelectorAll('[data-coin-winner]').forEach(button=>button.addEventListener('click',()=>chooseCoinWinner(button.dataset.coinWinner)));
    document.querySelectorAll('[data-coin-choice]').forEach(button=>button.addEventListener('click',()=>chooseCoinOption(button.dataset.coinChoice)));
    $('confirmCoinFlipBtn')?.addEventListener('click',confirmCoinFlip);
  }

  function initAmericanDartballScolia() {
    const status=$('status');
    const serialNumber=window.SCOLIA_CONFIG?.serialNumber;
    const accessToken=window.SCOLIA_CONFIG?.accessToken;
    if (!serialNumber||!accessToken) { if(status)status.textContent='Board-Status: Keine Scolia-Konfiguration';return; }
    try {
      scoliaSocket=new WebSocket(`wss://game.scoliadarts.com/api/v1/social?serialNumber=${encodeURIComponent(serialNumber)}&accessToken=${encodeURIComponent(accessToken)}`);
      scoliaSocket.onopen=()=>{if(status)status.textContent='Board-Status: Ready';};
      scoliaSocket.onclose=()=>{if(status)status.textContent='Board-Status: Offline';};
      scoliaSocket.onerror=()=>{if(status)status.textContent='Board-Status: Fehler';};
      scoliaSocket.onmessage=event=>{
        try {
          const message=JSON.parse(event.data);
          const payload=message.payload&&typeof message.payload==='object'?message.payload:message;
          const sector=String(payload.sector||payload.sectorResult||'').trim();
          if (!sector)return;
          const detectionId=String(payload.detectionId||payload.detectionTime||sector);
          if(detectionId&&detectionId===lastScoliaDetection)return;
          lastScoliaDetection=detectionId;
          const raw=payload.bounceout?'Miss':sector;
          processThrow(raw,{source:'scolia_ws',coordinates:Array.isArray(payload.coordinates)?payload.coordinates:null});
        } catch(error){console.error(error);}
      };
    } catch(error){console.error(error);if(status)status.textContent='Board-Status: Fehler';}
  }

  function init() {
    try { state=cleanState(JSON.parse(localStorage.getItem(STORAGE_KEY)||'null')); } catch(_) { state=initialState(); }
    if (!state.history.length) addHistory('Neues Spiel bereit. Münzwurf erforderlich.','period');
    bind();render();
    timerHandle=setInterval(updateClock,250);
  }

  window.initAmericanDartballScolia=initAmericanDartballScolia;
  document.addEventListener('DOMContentLoaded',init,{once:true});
})();
