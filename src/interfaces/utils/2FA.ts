import * as speakeasy from "speakeasy"
import { NotificationService } from "../services/Notification.service";
import moment from 'moment';
const crypto = require('crypto');

export class Util2FA {
  step = 90;
  hardCodeOtp = 12121
  hardCode = true
  constructor() {

  }

  newSecret(uuid: string) {
    return speakeasy.generateSecret({ length: 20, name: uuid });
  }
  generateNewToken() {
    if (this.hardCode) {
      return this.hardCodeOtp
    } else {
      return crypto.randomInt(99999, 999999)
    }

  }
  verifyToken(date: any) {
    console.log('date', date)
    return new Promise<any>(async (resolve, reject) => {
      var now = moment(new Date()); //todays date
      var end = moment(new Date(date)); // another date
      var duration = moment.duration(now.diff(end));
      var second = duration.asSeconds()
      let flag = second <= 90 ? true : false;
      resolve(flag)
    })
  }

  async sendMail(otp: string, receipt: any, jwtToken: string) {
    let data = { otp: otp, email: 'email' }
    await new NotificationService().sendPushNotification(
      JSON.stringify(receipt),
      "F2A",
      '',
      "web",
      jwtToken,
      data,
      "2FA login <> Shine",
      "Login Code is :" + otp)
  }


  async sendOtp(params: any) {
    //TODO write code for sms service
    return params.otp
  }
}


